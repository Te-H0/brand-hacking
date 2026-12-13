"""Report whether completed Korean calendar days still need review."""

import argparse
import json
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo


SEOUL = ZoneInfo("Asia/Seoul")
CATCH_UP_REQUIRED = 3


def review_window(reviewed_on, now):
    start = date.fromisoformat(reviewed_on) + timedelta(days=1)
    end = now.date() - timedelta(days=1)
    return (start, end) if start <= end else None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("catalog", type=Path)
    parser.add_argument("--wait-for-midnight", action="store_true")
    args = parser.parse_args()
    now = datetime.now(SEOUL)
    if args.wait_for_midnight and now.hour == 23 and now.minute >= 50:
        midnight = datetime.combine(now.date() + timedelta(days=1), datetime.min.time(), SEOUL)
        print("Calendar catch-up: waiting for midnight KST.", flush=True)
        while (delay := (midnight - datetime.now(SEOUL)).total_seconds()) > 0:
            time.sleep(min(delay, 30))

    reviewed_on = json.loads(args.catalog.read_text())["reviewedOn"]
    window = review_window(reviewed_on, datetime.now(SEOUL))
    if window is None:
        print(f"INCIDENT_CATCHUP_CURRENT {reviewed_on}")
        return 0
    start, end = window
    print(f"INCIDENT_CATCHUP_REQUIRED {start} {end}")
    return CATCH_UP_REQUIRED


if __name__ == "__main__":
    raise SystemExit(main())
