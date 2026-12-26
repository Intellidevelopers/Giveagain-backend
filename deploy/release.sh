#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
test -s .env || { echo 'Configure production .env first'; exit 1; }
chmod 600 .env
if [[ ${1:-} == --pull ]]; then
  GIT_TERMINAL_PROMPT=0 git pull --ff-only
fi
npm ci --include=dev
npm run build
NODE_ENV=production npm run providers:check
pm2 startOrRestart deploy/ecosystem.config.cjs --only giveagain-api --update-env
for i in {1..30}; do
  if curl -fsS --max-time 3 http://127.0.0.1:4124/ready 2>/dev/null | grep -q '"status":"ready"'; then
    echo 'GiveAgain ready'
    exit 0
  fi
  sleep 2
done
echo 'Readiness failed. Check pm2 logs giveagain-api.'
exit 1
