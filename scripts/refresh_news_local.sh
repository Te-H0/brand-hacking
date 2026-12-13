#!/usr/bin/env bash
set -euo pipefail

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if [[ "$(uname -s)" == Darwin && -z "${SSL_CERT_FILE:-}" && -r /etc/ssl/cert.pem ]]; then
  export SSL_CERT_FILE=/etc/ssl/cert.pem
fi

dry_run=false
case "${1:-}" in
  '') ;;
  --dry-run) dry_run=true ;;
  *) printf 'Usage: %s [--dry-run]\n' "$0" >&2; exit 2 ;;
esac

project="$(cd "$(dirname "$0")/.." && pwd)"
origin="$(git -C "$project" remote get-url origin)"
checkout="$(mktemp -d "${TMPDIR:-/tmp}/hacking-news-refresh.XXXXXXXX")"
trap 'rm -rf -- "$checkout"' EXIT

git_with_auth() {
  git -c credential.helper= -c 'credential.helper=!gh auth git-credential' "$@"
}

export GIT_TERMINAL_PROMPT=0
git_with_auth clone --quiet --depth 1 --branch main -- "$origin" "$checkout"
review_cache="$project/.hacking-news-cache/review.json"
incident_option=--wait-for-midnight
if "$dry_run"; then
  cp "$project/scripts/collect_news.py" "$project/scripts/check_incident_backlog.py" "$checkout/scripts/"
  incident_option=
  if [[ -f "$review_cache" ]]; then
    cp "$review_cache" "$checkout/review.json"
  fi
  review_cache="$checkout/review.json"
fi

publish_file() {
  local file="$1" message="$2"
  if git -C "$checkout" diff --quiet -- "$file"; then
    return 0
  fi
  if "$dry_run"; then
    git -C "$checkout" diff --stat -- "$file"
    return
  fi
  git -C "$checkout" -c user.name='Hacking News updater' \
    -c user.email='Te-H0@users.noreply.github.com' commit -m "$message" --only -- "$file" || return "$?"
  git_with_auth -C "$checkout" push origin HEAD:main
}

news_status=0
calendar_status=0
if python3 "$checkout/scripts/collect_news.py" --review-with-codex --review-cache "$review_cache"; then
  publish_file site/data/news.json 'Update collected and reviewed news' || news_status=$?
else
  news_status=$?
fi

python3 "$checkout/scripts/check_incident_backlog.py" "$checkout/site/data/incidents.json" \
  ${incident_option:+"$incident_option"} || calendar_status=$?

if "$dry_run"; then
  printf 'Dry run complete. Changes were kept in the temporary checkout.\n'
fi

if (( news_status != 0 || (calendar_status != 0 && calendar_status != 3) )); then
  printf 'Refresh finished with a failure (news=%s, calendar check=%s).\n' "$news_status" "$calendar_status" >&2
  exit 1
fi
exit "$calendar_status"
