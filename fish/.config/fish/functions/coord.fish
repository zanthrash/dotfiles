function coord --description 'Start a herdr coordinator on Opus for this repo: coord "<task list, modes, gates>"'
    set -l common (git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
    if test -z "$common"
        echo "coord: run this inside a git repo" >&2
        return 1
    end
    if test -z "$HC_TERMINAL_ID"
        echo "coord: not in a herdr terminal (HC_TERMINAL_ID unset); workers could not report back" >&2
        return 1
    end
    set -l repo (string replace -r '/\.git/?$' '' -- $common)
    claude --model opus --effort high "Use the herdr-coordinator skill. Repo: $repo. $argv"
end
