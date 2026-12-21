#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ $EUID -eq 0 ]]; then echo "Lancer avec un utilisateur Linux ordinaire, sans sudo." >&2; exit 1; fi
if ! command -v npm >/dev/null || ! node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"; then
  echo "Installer Node.js 24 et npm avant le premier démarrage." >&2
  exit 1
fi
export NEXT_TELEMETRY_DISABLED=1
if [[ ! -x node_modules/.bin/next || ! -e node_modules/embedded-postgres/package.json || ! -e node_modules/tsx/package.json ]]; then
  npm ci --no-audit
fi
exec node --import tsx scripts/demo.ts --durable
