# Origin

Based on `mods/agent-inspector` and the libs `codexlog.py`, `ui.js`, `agentname.js` from
[allen-hsu/herdr-ranch](https://github.com/allen-hsu/herdr-ranch) at commit b9c7fea, licensed under the Apache License 2.0
(see `LICENSE`). Not affiliated with or endorsed by that project.

## Changes (2026-12-06)

- `redact.py` (new): one redaction module for `inspect.py` and `codexlog.py` (the original had three narrower copies). Covers
  `sk_live_`, `"password": "..."`, `--password x`, `API_KEY: x`, `export SECRET_KEY=...`, JWTs, PEM private keys, `AIza`, `npm_`,
  `hf_`, URL credentials, `aws_secret_access_key = ...`, `X-Api-Key` headers. Best effort. Every string in the summary is also
  scrubbed before it is cached or printed.
- `inspect.py`: the pickled parser state (`inspect-<sid>.state`) is gone, so each changed transcript is parsed in full. The
  status-line snapshot (`claude-statusline.json`) is no longer read, and `accounts.py` is not included (a 9-line `claude_session()`
  reads `~/.claude/sessions/<pid>.json`). Cache folder is `~/.cache/herdr-agent-inspector/` (0700), separate from ranch's.
  Memory-file entries carry `openable` (real path under the home folder). Prices are ranch's, unverified: costs are approximate.
- `main.js`: polling and the 250 ms follow timer pause while the panel is not shown. The context tile shows tokens with the zone
  from the shared key `ranch.zone` (limits live only in `sheet-side-ranch/ctx.js`); no window size or percent. Memory files are
  no longer shown inline (that text bypassed redaction): Open / Show in Finder only for `openable` files. The "Session cost" tile
  (needed the snapshot) became "Recent cost". The command-bar `inspector.goto` key is gone. The Wide/Narrow button is kept: it
  resizes the `panel` node, which exists in the `ranch` layout.
- Not included: `lib.json` (ranch's installer file), `accounts.py`.
