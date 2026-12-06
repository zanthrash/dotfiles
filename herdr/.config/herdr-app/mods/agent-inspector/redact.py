"""The one place that decides what looks like a secret. Shared by inspect.py and codexlog.py.

Best effort, not a guarantee: patterns recognise common token shapes and `name = value` pairs for names that
sound secret. Everything is linear (no nested quantifiers) and bounded. Patched from herdr-ranch (Apache-2.0),
which had three copies of a narrower regex.
"""
import re

R = "[redacted]"

# Token shapes that are secrets wherever they appear.
_TOKENS = re.compile(
    r"xox[abpr]-[\w-]{8,}"
    r"|gh[pousr]_\w{20,}|github_pat_\w{20,}|glpat-[\w-]{20,}"
    r"|(?<![\w-])sk-[\w-]{16,}|(?<![\w-])[sr]k_(?:live|test)_\w{8,}"
    r"|AKIA[0-9A-Z]{16}|ASIA[0-9A-Z]{16}"
    r"|AIza[\w-]{30,}"
    r"|npm_\w{30,}|hf_\w{30,}"
    r"|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{4,}"                      # JWT
    r"|(?i:bearer|basic)\s+(?=[\w.~+/=-]*\d)[\w.~+/=-]{12,}"  # needs a digit: not "basic configuration"
)
# PEM private keys; the body is bounded, and an unterminated block is cut at the end of the string.
_PEM = re.compile(r"-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----[\s\S]{0,8000}?(?:-----END [A-Z ]{0,30}PRIVATE KEY-----|\Z)")
# scheme://user:password@host -> keep the scheme and host.
_URL = re.compile(r"(\b[A-Za-z][A-Za-z0-9+.-]{1,20}://)[^\s/:@]{1,100}:[^\s/@]{1,200}@")
# name = value / "name": "value" / --flag value, for names that sound secret.
_VALUE = r"""(?:"[^"\n]{1,300}"|'[^'\n]{1,300}'|[^\s"',;]{1,300})"""
_KV = re.compile(
    r"(?i)(\b[\w.-]{0,30}(?:password|passwd|passphrase|secret|token(?!s\b)|api[_-]?key|apikey|access[_-]?key|private[_-]?key|credential|authorization)"
    r"[\w.-]{0,20}[\"']?\s*[:=]\s*)" + _VALUE)
_AUTH = re.compile(r"(?i)(\bauthorization[\"']?\s*[:=]\s*[\"']?)(?:\w+\s+)?" + _VALUE)  # any scheme: Token x, Digest x, ApiKey x
_FLAG = re.compile(r"(?i)((?<![\w-])--?(?:password|passwd|pass|token|secret|api-?key|auth)(?:=|\s+))" + _VALUE)


def scrub(s):
    """Redact secret-looking text, keeping the rest as it is."""
    if not isinstance(s, str) or len(s) < 6:
        return s
    s = _PEM.sub(R, s)
    s = _TOKENS.sub(R, s)
    s = _URL.sub(lambda m: m.group(1) + R + "@", s)
    s = _AUTH.sub(lambda m: m.group(1) + R, s)
    s = _KV.sub(lambda m: m.group(1) + R, s)
    s = _FLAG.sub(lambda m: m.group(1) + R, s)
    return s


def scrub_tree(x):
    """Scrub every string value in a JSON-like structure (keys are left alone), in place where it can be."""
    if isinstance(x, str):
        return scrub(x)
    if isinstance(x, list):
        for i, v in enumerate(x):
            x[i] = scrub_tree(v)
    elif isinstance(x, dict):
        for k, v in x.items():
            x[k] = scrub_tree(v)
    return x
