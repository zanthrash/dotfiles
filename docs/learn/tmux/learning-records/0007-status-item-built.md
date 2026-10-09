# Status bar item: 5/6, built the todo pill

Lesson 7 (#() + status-interval, empty output hides, range=user|NAME + mouse_status_range, nested if -F; -E/-d and copy-mode recall): 5/6 first try. Built the todo pill unaided and correct: script (counts `- [ ]` in today's daily, hides at 0, own icon), range `todos` matching in theme.conf and the click binding, nested if with the normal click kept last. All work live.

Small slips: the script's header comment was copied from k8s-prod unchanged (says "red PROD warning"); the bind line got a leading space (harmless).

**Implications:** the "one name in two places" idea has landed (range name matched first time, after lesson 6's alias-name miss). Config editing is solid enough for recovery next: what to do when a config edit breaks tmux start (error line numbers, isolated test server, git to undo).
