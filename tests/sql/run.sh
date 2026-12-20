#!/usr/bin/env bash
# Tests supabase/schema.sql on a local PostgreSQL (14 or newer).
# Usage: tests/sql/run.sh            (uses the local "postgres" user)
#        PSQL="psql -h localhost -U me" tests/sql/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
PSQL=${PSQL:-"psql -X -q"}
DB=aidenff_schema_test
PAYLOAD=$(mktemp --suffix=.sql)
node --import ./tests/setup.mjs tests/sql/make_payload.mjs "$PAYLOAD"
chmod a+r "$PAYLOAD"
$PSQL -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
# Load the schema twice: it must be safe to run again.
$PSQL -d $DB -v ON_ERROR_STOP=1 -f tests/sql/supabase_stub.sql -f supabase/schema.sql -f supabase/schema.sql >/dev/null
$PSQL -d $DB -v ON_ERROR_STOP=1 -f "$PAYLOAD" -f tests/sql/test.sql
$PSQL -d postgres -c "drop database $DB" >/dev/null
unlink "$PAYLOAD"
