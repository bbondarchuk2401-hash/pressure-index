#!/usr/bin/env python3
# ВИПРОБУВАЛЬНИЙ СТЕНД «МОЗКУ»: будь-яка ідея з розбору помилок спершу проходить тут, на 4 роках кроком уперед (2023–26), і лише потім — у роботу.
#   python3 brain/lab.py                              норма: має дати PF ≈ 1,31 (4 600 угод)
#   python3 brain/lab.py --skip "act24*side>2"        не брати угоди, де умова виконана (назви ознак — NM, side = +1 лонг / −1 шорт, mc — компас, hour — година входу UTC)
#   python3 brain/lab.py --drop fund,fund72           навчати без цих ознак
# ПРАВИЛО: ідею записати ДО запуску. Прийняти, лише якщо PF кращий і в 2023–24, і в 2025–26, а різниця t ≥ 2. Рахувати кожну спробу: 20 спроб дають одну «вдалу» випадково.
import argparse,os,sys,time,hashlib,datetime as dt
import numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)));import train as Q
NM='act1 act4 act12 act24 act72 act168 act336 r30 sig pos24 pos168 pos720 top24 top168 top720 flow1 flow4 flow24 flow72 vol1 vol4 vol24 vol72 turn fund fund72 ls lsr dls4 dls24 dls72 rel1 rel4 rel24 rel72 rel168'.split()
hr=lambda y,m=1:int(dt.datetime(y+(m-1)//12,(m-1)%12+1,1,tzinfo=dt.timezone.utc).timestamp()//3600)
def ranks(F,drop=()):
    key=hashlib.md5((','.join(sorted(drop))+str(len(F['t']))+str(Q.PR)).encode()).hexdigest()[:10];f=f'/tmp/brain-lab-{key}.npy'
    if os.path.exists(f):return np.load(f)
    X=F['X'].copy()
    for d in drop:X[:,NM.index(d)]=0
    B=dict(X=X[::3],w=F['w'][::3],y={s:F['y'][s][::3] for s in'LS'},e={s:F['e'][s][::3] for s in'LS'});side=np.where(F['mc']<=Q.CROWD,'L','S');v=np.full(len(X),np.nan,np.float32);ed=[hr(2023,m) for m in range(1,49)]+[int(F['t'].max())+1]
    for a,b in zip(ed[:-1],ed[1:]):
        if a>=ed[-1]:break
        M,_=Q.fit([B],a)
        for s in'LS':
            k=np.flatnonzero((F['t']>=a)&(F['t']<b)&(side==s))
            if len(k):v[k]=Q.score(M[s],X[k])
        print('.',end='',flush=True)
    print();r=np.full(len(v),np.nan,np.float32);k=np.flatnonzero(np.isfinite(v));o=k[np.lexsort((v[k],F['t'][k]))];u,st,n=np.unique(F['t'][o],return_index=True,return_counts=True);r[o]=(np.arange(len(o))-np.repeat(st,n)+1)/np.repeat(n,n);np.save(f,r);return r
def book(F,r,ok=None,perday=4,slots=8,top=.8):
    m=np.isfinite(r)&(r>=top)
    if ok is not None:m&=ok
    k=np.flatnonzero(m);k=k[np.lexsort((-r[k],F['t'][k]))];L=F['mc']<=Q.CROWD;op=[];day=-1;nd=0;li=-1;out=[]
    for i in k:
        t=F['t'][i];d=(t+1)//24
        if d!=day:day,nd=d,0
        op=[x for x in op if x[0]>t]
        if nd>=perday or len(op)>=slots or t==li or any(x[1]==F['j'][i] for x in op):continue
        s='L' if L[i] else'S';op.append((F['e'][s][i],F['j'][i]));nd+=1;li=t;out.append((t,i,F['R'][s][i]))
    return np.array(out)
pf=lambda R:R[R>0].sum()/max(1e-9,-R[R<0].sum())
def week(o,a,b):return np.bincount(((o[:,0]-a)//72).astype(int),o[:,2],(b-a)//72+1)
def rep(nm,o):
    R=o[:,2];y=[pf(R[(o[:,0]>=hr(k))&(o[:,0]<hr(k+1))]) for k in range(2023,2027)];c=np.cumsum(R);print(f"{nm}: угод {len(R)}, PF {pf(R):.2f} [{' '.join(f'{v:.2f}' for v in y)}], 2023–24 {pf(R[o[:,0]<hr(2025)]):.2f}, 2025–26 {pf(R[o[:,0]>=hr(2025)]):.2f}, сума {R.sum():.0f} R, просадка {(np.maximum.accumulate(np.r_[0,c])[1:]-c).max():.0f} R")
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('--skip');a.add_argument('--drop',default='');a=a.parse_args();F=Q.full();r=ranks(F);b=book(F,r);rep('Норма  ',b)
    if a.skip or a.drop:
        r2=ranks(F,[x for x in a.drop.split(',') if x]) if a.drop else r;ok=None
        if a.skip:E={n:F['X'][:,i] for i,n in enumerate(NM)};E.update(side=np.where(F['mc']<=Q.CROWD,1,-1),mc=F['mc'],hour=(F['t']+1)%24,np=np);ok=~eval(a.skip,{},E)
        v=book(F,r2,ok);rep('Варіант',v);A,Z=hr(2023),int(F['t'].max())+1;d=week(v,A,Z)-week(b,A,Z);h=len(d)//2;T=lambda x:x.mean()/x.std()*len(x)**.5 if x.std()>0 else 0
        print(f"Різниця: {d.sum():+.0f} R, t {T(d):.2f} (2023–24 {T(d[:h]):.2f}, 2025–26 {T(d[h:]):.2f}) →",'ПРОЙШЛА' if T(d)>=2 and pf(v[v[:,0]<hr(2025),2])>pf(b[b[:,0]<hr(2025),2]) and pf(v[v[:,0]>=hr(2025),2])>pf(b[b[:,0]>=hr(2025),2]) else 'НЕ ПРОЙШЛА')
