#!/bin/sh
# Stop on migration failure and let the web server receive shutdown signals.
set -eu
node scripts/migrate.mjs
exec node ./node_modules/next/dist/bin/next start -p "${PORT:-3000}" -H 0.0.0.0
