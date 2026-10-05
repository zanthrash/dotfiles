# k9s scoped to the current repo's Helm app. Terminal workflow 2026, ticket 12 (rules: research/k9s-scoping.md).
#   app       = Chart.yaml `name`  (chart: apps/<x>/helm if you're inside apps/<x>, else helm | server/helm | infra/helm)
#   namespace = values-<env>.yaml `namespace:`
#   context   = dev/qa → $K9S_HERE_CTX_NONPROD, prod → $K9S_HERE_CTX_PROD (+ --readonly)
# Contexts + login hint come from ~/.config/fish/conf.d/work.fish (git-ignored), e.g.
#   set -gx K9S_HERE_CTX_NONPROD my-nonprod-ctx; set -gx K9S_HERE_CTX_PROD my-prod-ctx
#   set -gx K9S_HERE_LOGIN "mycloud login --env"     # hint shown when access fails; env name appended
# Always passes --context, so your login tool's current-context never decides where you land.
function k9s-here -d "k9s for this repo's Helm app: k9s-here [dev|qa|prod]"
    set -l env (string lower -- "$argv[1]")
    test -n "$env"; or set env dev
    if not contains -- $env dev qa prod
        echo "usage: k9s-here [dev|qa|prod]" >&2
        return 1
    end

    set -l root (git rev-parse --show-toplevel 2>/dev/null)
    or begin; echo "k9s-here: not in a git repo" >&2; return 1; end

    set -l chart
    set -l app (string match -r '^apps/([^/]+)/' -- (string replace -- "$root/" '' "$PWD/"))[2]
    test -n "$app"; and test -f $root/apps/$app/helm/Chart.yaml; and set chart $root/apps/$app/helm
    if not set -q chart[1]
        for d in helm server/helm infra/helm
            if test -f $root/$d/Chart.yaml
                set chart $root/$d
                break
            end
        end
    end
    set -q chart[1]; or begin; echo "k9s-here: no Helm chart in $root" >&2; return 1; end

    set -l name (__k9s_here_yaml name $chart/Chart.yaml)
    set -l ns (__k9s_here_yaml namespace $chart/values-$env.yaml)
    test -n "$ns"; or begin; echo "k9s-here: no namespace in $chart/values-$env.yaml" >&2; return 1; end

    if not set -q K9S_HERE_CTX_NONPROD; or not set -q K9S_HERE_CTX_PROD
        echo "k9s-here: set K9S_HERE_CTX_NONPROD and K9S_HERE_CTX_PROD (see ~/.config/fish/conf.d/work.fish)" >&2
        return 1
    end
    set -l ctx $K9S_HERE_CTX_NONPROD
    set -l login nonprod
    set -l ro
    if test $env = prod
        set ctx $K9S_HERE_CTX_PROD
        set login prod
        set ro --readonly
    end

    echo "k9s → $name · ns $ns · $ctx $ro"
    if not kubectl --context $ctx --request-timeout=8s -n $ns auth can-i list pods >/dev/null 2>&1
        echo "k9s-here: no access to $ns on $ctx — log in first:  "(set -q K9S_HERE_LOGIN; and echo "$K9S_HERE_LOGIN $login"; or echo "your cluster login for $login") >&2
        return 1
    end
    k9s --context $ctx -n $ns -c "pods app.kubernetes.io/name=$name" $ro
end

function __k9s_here_yaml -a key file -d "top-level scalar from a yaml file"
    string replace -r "^$key:\s*" '' -- (grep -m1 "^$key:" $file 2>/dev/null) | string replace -r '\s+#.*$' '' | string trim -c '"\' '
end
