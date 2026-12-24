#!/usr/bin/env python3
# «МОЗОК»: щомісячне переучування з іспитом (24.12.2026). Запускає .github/workflows/brain-train.yml або тижневий розбір.
#   python3 brain/train.py --init          перша модель лише з base.npz
#   python3 brain/train.py --server URL    довчити на оцінках із сервера, скласти іспит, замінити модель, якщо не гірша
# Навчання: одна модель на лонг, одна на шорт. Ціль — на скільки R монета пройшла краще за середнє всіх монет тієї самої години (72 год, стоп 1,5σ, ціль 3σ, витрати 0,2 % + фандинг).
# ІСПИТ (записано до старту): свіжі години за останні ≥ 14 днів; чинна модель проти такої самої, навченої ДО цих годин; рахуємо середній виграш верхніх 20 % монет у бік компаса.
#   Нова ставиться, якщо не гірша більш ніж на 0,02 R. (Крок уперед 2023–26: «міняти щомісяця» PF 1,31, «лише якщо краща» 1,28, «не міняти ніколи» 1,17.)
import argparse,gzip,io,json,os,re,subprocess,sys,time
import numpy as np,lightgbm as lgb
D=os.path.dirname(os.path.abspath(__file__));CROWD=.473807;TOL=.02
PR=dict(objective='regression',learning_rate=.03,num_leaves=15,min_data_in_leaf=2000,feature_fraction=.5,bagging_fraction=.7,bagging_freq=1,lambda_l2=20,verbose=-1,num_threads=2,seed=7,deterministic=True)
def tojson(s):
    out=[]
    for b in re.split(r'\nTree=\d+\n',s)[1:]:
        d=dict(l.split('=',1) for l in b.split('\nend of trees')[0].strip().split('\n') if '=' in l);n=int(d['num_leaves']);f=lambda k,t:[t(x) for x in d.get(k,'').split()] if n>1 else []
        out.append([f('split_feature',int),f('threshold',float),f('decision_type',int),f('left_child',int),f('right_child',int),[float('%.9g'%float(x)) for x in d['leaf_value'].split()]])
    return out
def score(T,X): # той самий обхід дерев, що на сервері
    s=np.zeros(len(X))
    for f,th,dt,L,R,V in T:
        if not f:s+=V[0];continue
        f,th,dt,L,R,V=map(np.array,(f,th,dt,L,R,V));n=np.zeros(len(X),int);a=np.ones(len(X),bool)
        while a.any():
            i=np.flatnonzero(a);q=n[i];v=X[i,f[q]].astype(float);mt=dt[q]>>2&3;v=np.where(np.isnan(v)&(mt!=2),0,v);left=np.where(np.isnan(v),(dt[q]&2)>0,v<=th[q]);n[i]=np.where(left,L[q],R[q]);a=n>=0
        s+=V[~n]
    return s
def full(): # уся історія рішень 2021-12…2026-12: ознаки (255 кошиків → медіана кошика), R лонга й шорта, компас
    z=np.load(f'{D}/base.npz');Q=z['Q'];X=np.empty(Q.shape,np.float32)
    for k in range(Q.shape[1]):X[:,k]=np.r_[z['rep'][k],np.nan][Q[:,k]]
    t=z['t'].astype(np.int64);u,iv,cn=np.unique(t,return_inverse=True,return_counts=True);R={'L':z['RL'].astype(np.float32),'S':z['RS'].astype(np.float32)};y={}
    for s in'LS':c=np.clip(R[s],-1.3,3).astype(np.float64);y[s]=(c-(np.bincount(iv,c)/cn)[iv]).astype(np.float32)
    return dict(X=X,t=t,j=z['j'].astype(int),e={s:t+z['e'+s] for s in'LS'},R=R,y=y,w=(1/cn[iv]).astype(np.float32),hours=u,iv=iv,mc=z['mc'][np.searchsorted(z['hours'],t)],coins=z['coins'])
def base(): # для навчання — кожен третій рядок
    F=full();q=slice(None,None,3);return dict(X=F['X'][q],t=F['t'][q],w=F['w'][q],y={s:F['y'][s][q] for s in'LS'},e={s:F['e'][s][q] for s in'LS'})
def get(u):
    b=subprocess.run(['curl','-sf','--compressed','-m','300',u],capture_output=True,check=True).stdout
    while b[:2]==b'\x1f\x8b':b=gzip.decompress(b)
    return b.decode()
def fresh(url): # рядки brain-rows (ознаки) + brain-lab (оцінки через 72 год)
    L=[x['f'] for x in json.loads(get(url+'/hist'))];rd=lambda p:[json.loads(l) for f in sorted(L) if f.startswith(p) for l in get(url+'/hist?f='+f).split('\n') if l.strip()]
    rows={r['t']:r for r in rd('brain-rows-')};lab={r['t']:r for r in rd('brain-lab-')};X,t,mc,y,e,w,hr=[],[],[],{'L':[],'S':[]},{'L':[],'S':[]},[],0
    for k in sorted(lab):
        if k not in rows:continue
        r=rows[k];g={x[0]:x for x in lab[k]['l']};ix=[i for i,c in enumerate(r['c']) if c in g]
        if len(ix)<15:continue
        hr+=1;X+=[[np.nan if v is None else v for v in r['x'][i]] for i in ix];t+=[k]*len(ix);mc+=[r['mc']]*len(ix);w+=[1/len(ix)/3]*len(ix) # base — кожен третій рядок, тому свіжі з вагою 1/3
        for q,s in enumerate('LS'):
            R=np.clip([g[r['c'][i]][1+2*q] for i in ix],-1.3,3);y[s]+=list(R-R.mean());e[s]+=[k+g[r['c'][i]][2+2*q] for i in ix]
    A=np.asarray;return dict(X=A(X,np.float32).reshape(-1,36),t=A(t,np.int64),mc=A(mc,float),y={s:A(y[s],np.float32) for s in y},e={s:A(e[s],np.int64) for s in e},w=A(w,np.float32),hours=hr,all=len(rows))
def fit(P,before,rounds=120):
    M={}
    for s in'LS':
        X,y,w=[np.concatenate([p[k] if k in('X','w') else p['y'][s] for p in P]) for k in('X','y','w')];e=np.concatenate([p['e'][s] for p in P]);m=e<before-24
        M[s]=tojson(lgb.train(PR,lgb.Dataset(X[m],y[m],weight=w[m]*len(X)/1e4),rounds).model_to_string())
    return M,int(m.sum())
def exam(M,F,m): # середній виграш верхніх 20 % у бік компаса, R на угоду
    ix=np.flatnonzero(m);V={s:score(M[s],F['X'][ix]) for s in'LS'};t=F['t'][ix];o=np.argsort(t,kind='stable');u,st=np.unique(t[o],return_index=True);out=[]
    for k,q in zip(u,np.split(o,st[1:])):
        s='L' if F['mc'][ix[q[0]]]<=CROWD else 'S';v=V[s][q];r=(np.argsort(np.argsort(v))+1)/len(q);out.append([k,float(F['y'][s][ix[q]][r>=.8].mean())])
    return np.array(out)
def save(M,ver,n,until,extra):
    json.dump(dict(ver=ver,made=int(time.time()*1000),until=until,rows=n,**extra,L={'t':M['L']},S={'t':M['S']}),open(f'{D}/model.json','w'),separators=(',',':'))
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('--init',action='store_true');a.add_argument('--server');a.add_argument('--dry',action='store_true');a.add_argument('--min-days',type=int,default=14);a=a.parse_args();B=base();LOG=f'{D}/exams.json';log=json.load(open(LOG)) if os.path.exists(LOG) else []
    if a.init:
        M,n=fit([B],int(B['t'].max())+200);save(M,1,n,int(B['t'].max())*3600000,{});json.dump([dict(at=int(time.time()*1000),ver=1,res='перша модель',rows=n)],open(LOG,'w'),ensure_ascii=False,indent=0);print('модель 1, рядків',n);sys.exit()
    F=fresh(a.server.rstrip('/'));now=int(time.time()//3600);cur=json.load(open(f'{D}/model.json'));days=len(np.unique(F['t']//24)) if len(F['t']) else 0;print(f"свіжих годин {F['hours']} (днів {days}), рядків {len(F['t'])}, записано годин {F['all']}")
    since=max(cur['until']//3600000,max([x.get('to',0)//3600000 for x in log]+[0]));m=F['t']>since if days else np.zeros(0,bool);ed=len(np.unique(F['t'][m]//24)) if days else 0
    if ed<a.min_days:print(f'для іспиту свіжих днів {ed}, треба {a.min_days} — модель лишається');sys.exit()
    t0=int(F['t'][m].min());cand,_=fit([B,F],t0);old={s:cur[s]['t'] for s in'LS'};x,y=exam(old,F,m),exam(cand,F,m);d=y[:,1]-x[:,1];ok=d.mean()>=-TOL;M,n=fit([B,F],now);z=exam(M,F,m)
    rec=dict(at=int(time.time()*1000),frm=t0*3600000,to=int(F['t'][m].max())*3600000,hours=len(x),days=ed,old=round(float(x[:,1].mean()),4),new=round(float(y[:,1].mean()),4),res='замінено' if ok else 'лишилась стара',ver=cur['ver']+(1 if ok else 0),rows=n);print(json.dumps(rec,ensure_ascii=False))
    if not a.dry:
        if ok:save(M,cur['ver']+1,n,now*3600000,{'exam':rec})
        json.dump(log+[rec],open(LOG,'w'),ensure_ascii=False,indent=0)
