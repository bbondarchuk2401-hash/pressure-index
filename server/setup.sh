#!/bin/bash
# «План Б» поруч з аналізатором. Запускати на сервері від root:
#   curl -fsSL https://raw.githubusercontent.com/bbondarchuk2401-hash/pressure-index/planb/server/setup.sh | bash
# Прибрати все:  bash /opt/planb/server/setup.sh remove
#
# Аналізатор (служба pi-worker, тека /opt/pi, дані /var/lib/pi) скрипт не чіпає й не перезапускає.
# Програма – це готові файли, окремого процесу в неї немає.
set -euo pipefail

main() {
  local DIR=/opt/planb CONF=/etc/caddy/Caddyfile PART=/etc/caddy/planb.caddy CRON=/etc/cron.d/planb
  local REPO=https://github.com/bbondarchuk2401-hash/pressure-index
  [ "$(id -u)" = 0 ] || { echo "Потрібен root."; exit 1; }

  if [ "${1:-}" = remove ]; then
    sed -i '\#^import /etc/caddy/planb.caddy$#d' "$CONF"; rm -f "$PART" "$CRON"
    systemctl reload caddy; rm -rf "$DIR"; echo "«План Б» прибрано. Аналізатор не чіпав."; exit 0
  fi

  local HOST SITE MEM DISK PID
  HOST=$(cat /etc/pi-host); SITE="planb.$HOST"
  MEM=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); DISK=$(df -Pm / | awk 'NR==2{print $4}')
  echo "Вільно: памʼять $MEM МБ, диск $DISK МБ"
  if [ "$MEM" -lt 80 ] || [ "$DISK" -lt 500 ]; then echo "Запасу замало. Нічого не змінив."; exit 1; fi
  PID=$(systemctl show -p MainPID --value pi-worker)

  if [ -d "$DIR/.git" ]; then nice -n 19 git -C "$DIR" pull -q --ff-only
  else nice -n 19 git clone -q --depth 1 --single-branch -b planb "$REPO" "$DIR"; fi
  chmod -R a+rX "$DIR"

  cp -a "$CONF" "$CONF.planb-copy"
  sed "s/__SITE__/$SITE/" "$DIR/server/planb.caddy" > "$PART"
  grep -qxF "import $PART" "$CONF" || printf '\nimport %s\n' "$PART" >> "$CONF"
  if ! caddy validate --config "$CONF" --adapter caddyfile >/dev/null 2>&1 || ! systemctl reload caddy; then
    cp -a "$CONF.planb-copy" "$CONF"; rm -f "$PART"; systemctl reload caddy || true
    echo "Вебсервер не прийняв налаштування. Повернув усе, як було."; exit 1
  fi

  # раз на годину забрати нову версію; перезапускати нічого не треба
  echo "23 * * * * root nice -n 19 git -C $DIR pull -q --ff-only >/dev/null 2>&1" > "$CRON"

  echo "Чекаю сертифікат…"
  local ok=0
  for _ in $(seq 1 30); do curl -fsS -m 5 -o /dev/null "https://$SITE/" 2>/dev/null && { ok=1; break; }; sleep 3; done
  [ "$(systemctl show -p MainPID --value pi-worker)" = "$PID" ] && echo "Аналізатор не перезапускався." || echo "Увага: аналізатор за цей час перезапустився сам."
  [ "$ok" = 1 ] && echo "Готово: https://$SITE" || echo "Файли на місці, але адреса ще не відповідає. Спробуй за кілька хвилин: https://$SITE"
}
main "$@"
