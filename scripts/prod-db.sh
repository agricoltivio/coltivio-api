#!/usr/bin/env bash
# Prod DB access without the connection string on disk: it's fetched on every run and only
# lives in this process's environment.
#
#   scripts/prod-db.sh                 opens psql on prod
#   scripts/prod-db.sh -c "select 1"   psql with these flags
#   scripts/prod-db.sh <command...>    runs the command with PROD_DATABASE_URL set
#
# Where the connection string comes from:
#   PROD_DB_URL_COMMAND set (e.g. in your shell profile): a command that prints it, from whatever
#     secret store you use, e.g.
#       export PROD_DB_URL_COMMAND='bw get password coltivio-prod-db --session "$(bw unlock --raw)"'
#       export PROD_DB_URL_COMMAND='op read op://Coltivio/prod-db/password'
#       export PROD_DB_URL_COMMAND='security find-generic-password -s coltivio-prod-db -w'
#   otherwise: asked for with hidden input
set -euo pipefail

if [[ -n "${PROD_DB_URL_COMMAND:-}" ]]; then
  PROD_DATABASE_URL=$(bash -c "$PROD_DB_URL_COMMAND")
else
  echo "Paste the prod DB connection string (input hidden), then press enter:" >&2
  # From the terminal, so SQL piped into this script still reaches psql
  read -rs PROD_DATABASE_URL </dev/tty
  echo >&2
fi

if [[ ! "$PROD_DATABASE_URL" =~ ^postgres(ql)?:// ]]; then
  echo "That doesn't look like a postgres connection string (expected postgres:// or postgresql://), aborting." >&2
  exit 1
fi
export PROD_DATABASE_URL

# No arguments or psql flags (e.g. -c "select ..."): psql on prod
if [[ $# -eq 0 || "$1" == -* ]]; then
  exec psql "$PROD_DATABASE_URL" "$@"
fi
exec "$@"
