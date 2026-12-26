#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
site=$(realpath -e "${1:?Pass the existing wealthwiseedu.com site file}")
[[ "$site" == /etc/nginx/* && -f "$site" ]]
snippet=/etc/nginx/snippets/giveagain.conf
mapfile=/etc/nginx/conf.d/giveagain-map.conf
anchor='include /etc/nginx/snippets/tikbase.conf;'
grep -q 'server_name wealthwiseedu.com' "$site"
[[ $(grep -Fc "$anchor" "$site") == 1 ]]
if grep -q 'giveagain' "$site" || [[ -e $snippet || -e $mapfile ]]; then
  echo "GiveAgain configuration already present. Inspect before updating."
  exit 1
fi
nginx -t
curl -fsS --max-time 5 http://127.0.0.1:4124/ready | grep -q '"status":"ready"'
backup=$(mktemp -d /root/giveagain-nginx.XXXXXXXX)
cp -p "$site" "$backup/original"
echo "Backup saved in $backup"
rollback() {
  cp -p "$backup/original" "$site"
  rm -f "$snippet" "$mapfile"
  nginx -t && systemctl reload nginx
}
trap rollback ERR
install -m 644 giveagain.conf "$snippet"
install -m 644 giveagain-map.conf "$mapfile"
sed -i '\|include /etc/nginx/snippets/tikbase.conf;|a\    include /etc/nginx/snippets/giveagain.conf;' "$site"
nginx -t
systemctl reload nginx
sleep 2
curl -fsSL --resolve wealthwiseedu.com:443:127.0.0.1 --max-time 10 https://wealthwiseedu.com/giveagain/ready | grep -q '"status":"ready"'
trap - ERR
echo 'GiveAgain HTTPS ready'
