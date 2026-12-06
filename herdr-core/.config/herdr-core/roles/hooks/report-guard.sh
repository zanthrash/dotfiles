#!/usr/bin/env bash
# Herdr implementer report guard. Usage: report-guard.sh clear|mark|check
# Hook input (JSON) arrives on stdin. Fail-open: any problem => exit 0.
# No-op outside a herdr worker (no HC_TERMINAL_ID).
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
dir="${CLAUDE_PROJECT_DIR:-$PWD}/.herdr-review"
id=$(printf '%s' "$HC_TERMINAL_ID" | tr -c 'A-Za-z0-9._-' '_')
marker="$dir/.reported-$id"
input=$(cat 2>/dev/null) || input=""
case "${1:-}" in
  clear)  rm -f "$marker" 2>/dev/null; exit 0 ;;
  mark)
    case "$input" in
      *"hc send"*) mkdir -p "$dir" 2>/dev/null && : >"$marker" 2>/dev/null ;;
    esac
    exit 0 ;;
  check)
    # Loop guard: already continuing from a stop hook => allow.
    case "$input" in *'"stop_hook_active":true'*|*'"stop_hook_active": true'*) exit 0 ;; esac
    [ -e "$marker" ] && exit 0
    echo "You have not run 'hc send <coordinator> \"<report>\"' this turn. Run it with your Bash tool (READY-FOR-REVIEW, a blocker, or the final report), then end your turn." >&2
    exit 2 ;;
esac
exit 0
