#!/usr/bin/env bash
# Sets up cron jobs for the GKToday and Drishti scrapers.
# Run once on the server:  bash scrapers/setup_cron.sh
#
# Schedule (server time is UTC):
#   GKToday  → 12:00 UTC (05:30 pm IST)
#   Drishti  → 16:00 UTC (09:30 pm IST)
#
# Logs go to /var/log/govt_prep/scrapers/, which the admin panel's
# "View Job Run log" dialog reads (see utils/scriptCatalog.js CRON_LOG_DIR).

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
PYTHON="$SCRIPT_DIR/.venv/bin/python"
LOG_DIR="/var/log/govt_prep/scrapers"
MARKER="# GovtPrep scrapers"

# ── pre-flight checks ──────────────────────────────────────────────────────────

if [ ! -f "$PYTHON" ]; then
  echo "ERROR: venv not found at $SCRIPT_DIR/.venv"
  echo "Run:  cd $SCRIPT_DIR && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt"
  echo "Then: $SCRIPT_DIR/.venv/bin/crawl4ai-setup   # installs Playwright/Chromium for GKToday"
  exit 1
fi

if [ ! -f "$BACKEND_DIR/.env" ]; then
  echo "ERROR: .env not found at $BACKEND_DIR"
  echo "Create it with mongoDB_URL set before continuing."
  exit 1
fi

mkdir -p "$LOG_DIR"

# ── cron lines ─────────────────────────────────────────────────────────────────

GKTODAY_JOB="0 12 * * * (cd $SCRIPT_DIR/gktoday && $PYTHON gktoday_scraper.py && $PYTHON gktoday_dump.py) >> $LOG_DIR/gktoday.log 2>&1"
DRISHTI_JOB="0 16 * * * (cd $BACKEND_DIR && $PYTHON scrapers/drishti/drishti_ias_scraper.py --output scrapers/drishti/drishti_articles.json && $PYTHON scrapers/drishti/drishti_dump.py scrapers/drishti/drishti_articles.json) >> $LOG_DIR/drishti.log 2>&1"

# Merge into existing crontab, removing any previous scraper entries first
# (current jobs, the marker comment, and the old run_* / *_entry.py lines).
(
  crontab -l 2>/dev/null \
    | grep -v -e "$MARKER" -e "gktoday_scraper.py" -e "drishti_ias_scraper.py" -e "run_gktoday" -e "run_drishti" \
             -e "gktoday_entry" -e "drishti_entry" \
    || true
  echo "$MARKER (server time is UTC: 12:00 UTC = 17:30 IST, 16:00 UTC = 21:30 IST)"
  echo "$GKTODAY_JOB"
  echo "$DRISHTI_JOB"
) | crontab -

echo "Cron jobs installed:"
echo "  GKToday  → 12:00 UTC (05:30 pm IST) — logs: $LOG_DIR/gktoday.log"
echo "  Drishti  → 16:00 UTC (09:30 pm IST) — logs: $LOG_DIR/drishti.log"
echo ""
echo "Verify with:  crontab -l"
