#!/bin/bash
# Нічого заповнювати не треба: просто встав цей скрипт при створенні сервера.
# Встановлення програми «Індекс тиску» на сервер (Ubuntu 24.04). Запускається один раз при створенні.
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git nodejs caddy curl
id pi >/dev/null 2>&1 || useradd -m -s /bin/bash pi
git clone https://github.com/bbondarchuk2401-hash/pressure-index /opt/pi
chown -R pi:pi /opt/pi
mkdir -p /var/lib/pi && chown pi:pi /var/lib/pi
printf 'COINS=BTC,ETH,SOL\nPORT=8080\n' > /etc/pi.env
chmod 600 /etc/pi.env
cat > /etc/systemd/system/pi-worker.service <<'UNIT'
[Unit]
Description=Pressure index worker
After=network-online.target
Wants=network-online.target
[Service]
User=pi
EnvironmentFile=/etc/pi.env
WorkingDirectory=/opt/pi
ExecStart=/usr/bin/node server/worker.mjs
Restart=always
RestartSec=20
[Install]
WantedBy=multi-user.target
UNIT
cat > /usr/local/bin/pi-update <<'UPD'
#!/bin/bash
# кожні 5 хв: підтягнути оновлення з GitHub і перезапустити, якщо щось змінилось
old=$(sudo -u pi git -C /opt/pi rev-parse HEAD)
sudo -u pi git -C /opt/pi pull -q --ff-only || exit 0
new=$(sudo -u pi git -C /opt/pi rev-parse HEAD)
[ "$old" != "$new" ] && systemctl restart pi-worker
exit 0
UPD
chmod +x /usr/local/bin/pi-update
echo '*/5 * * * * root /usr/local/bin/pi-update' > /etc/cron.d/pi-update
systemctl daemon-reload
systemctl enable --now pi-worker
# HTTPS: безкоштовна адреса IP.sslip.io, сертифікат Caddy отримує сам
IP=$(curl -s http://169.254.169.254/metadata/v1/interfaces/public/0/ipv4/address)
HOST="${IP//./-}.sslip.io"
printf '%s {\n  reverse_proxy 127.0.0.1:8080\n}\n' "$HOST" > /etc/caddy/Caddyfile
echo "$HOST" > /etc/pi-host
systemctl restart caddy
