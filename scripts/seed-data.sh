#!/usr/bin/env bash
# Fill the dev data folder with realistic sample data ("Biology 101") so every page can be reviewed with data.
#
#   scripts/seed-data.sh             seed (does nothing if the folder is already seeded)
#   scripts/seed-data.sh --reset     delete everything first, then seed (asks before deleting)
#   scripts/seed-data.sh --init      create a brand-new data folder (when none exists yet)
#   scripts/seed-data.sh --help      all options
#
# Acts on the same folder as scripts/dev-backend.sh ($SCHOLARDESK_ROOT/.scholardesk-dev) unless you set
# SCHOLARDESK_DATA_DIR or pass --data-dir. Undo it with scripts/clear-data.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/dev-env.sh
export SCHOLARDESK_DATA_DIR="${SCHOLARDESK_DATA_DIR:-$SCHOLARDESK_ROOT/.scholardesk-dev}"
cd backend
exec python -m scholardesk.devdata.seed "$@"
