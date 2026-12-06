#!/usr/bin/env bash
# Herdr implementer report guard (a nudge, not a guarantee).
# Usage: report-guard.sh clear|mark|check. Hook input (JSON) arrives on stdin.
# Fail-open: if jq is missing or the state dir/counter is unusable, check allows
# (never blocks). Otherwise it blocks at most 2 times per prompt.
# No-op outside a herdr worker (no HC_TERMINAL_ID).
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
dir="${TMPDIR:-/tmp}/herdr-report-guard"
id=$(printf '%s' "$HC_TERMINAL_ID" | tr -c 'A-Za-z0-9._-' '_')
marker="$dir/$id.reported"
count="$dir/$id.blocks"
max_blocks=2
input=$(cat 2>/dev/null) || input=""
case "${1:-}" in
  clear)  rm -f "$marker" "$count" 2>/dev/null; exit 0 ;;
  mark)
    # Only the Bash command itself counts (never its output), anchored to a command start.
    command -v jq >/dev/null 2>&1 || exit 0
    cmd=$(printf '%s' "$input" | jq -r '.tool_input.command // empty' 2>/dev/null) || exit 0
    nl=$'\n'
    re="(^|[;&|(]|$nl)[[:space:]]*hc[[:space:]]+send([[:space:]]|\$)"
    if [[ "$cmd" =~ $re ]]; then
      mkdir -p "$dir" 2>/dev/null && : >"$marker" 2>/dev/null
    fi
    exit 0 ;;
  check)
    command -v jq >/dev/null 2>&1 || exit 0
    mkdir -p "$dir" 2>/dev/null && [ -w "$dir" ] || exit 0
    [ -e "$marker" ] && exit 0
    n=$(cat "$count" 2>/dev/null) || n=0
    case "$n" in ''|*[!0-9]*) n=0 ;; esac
    [ "$n" -ge "$max_blocks" ] && exit 0
    echo $((n + 1)) >"$count" 2>/dev/null || exit 0
    echo "You have not run 'hc send <coordinator> \"<report>\"' this turn. Run it with your Bash tool (READY-FOR-REVIEW, a blocker, a one-line status, or the final report), then end your turn." >&2
    exit 2 ;;
esac
exit 0
