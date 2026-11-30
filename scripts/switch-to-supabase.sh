#!/usr/bin/env bash
# Run once after the owner attaches Supabase (Vercel → gym-ms → Storage → Supabase).
# The Vercel build ("vercel-build") migrates the attached database and, with SEED_DEMO=1, loads
# the DEMO data. This script only sets the two flags, redeploys and verifies. No secrets are printed.
set -euo pipefail
cd "$(dirname "$0")/.."
vercel env ls production 2>/dev/null | grep -q POSTGRES_URL || { echo "POSTGRES_URL not attached yet"; exit 1; }
for v in SEED_DEMO SHOW_DEMO_BANNER; do
  vercel env ls production 2>/dev/null | grep -q "^ *$v " || printf '1' | vercel env add "$v" production >/dev/null
done
vercel deploy --prod --yes >/dev/null
for i in 1 2 3; do curl -s https://gym-ms-iota.vercel.app/api/health; echo; done
