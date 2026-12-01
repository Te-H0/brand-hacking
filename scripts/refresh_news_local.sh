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
if "$dry_run"; then
  cp "$project/scripts/collect_news.py" "$checkout/scripts/collect_news.py"
  if [[ -f "$review_cache" ]]; then
    cp "$review_cache" "$checkout/review.json"
  fi
  review_cache="$checkout/review.json"
fi
python3 "$checkout/scripts/collect_news.py" --review-with-codex --review-cache "$review_cache"

git -C "$checkout" add -- site/data/news.json
if git -C "$checkout" diff --cached --quiet; then
  printf 'No news changes to publish.\n'
  exit 0
fi
if "$dry_run"; then
  git -C "$checkout" diff --cached --stat
  printf 'Dry run complete. News changes were kept in the temporary checkout.\n'
  exit 0
fi

git -C "$checkout" -c user.name='Hacking News updater' \
  -c user.email='Te-H0@users.noreply.github.com' commit -m 'Update collected and reviewed news'
git_with_auth -C "$checkout" push origin HEAD:main
