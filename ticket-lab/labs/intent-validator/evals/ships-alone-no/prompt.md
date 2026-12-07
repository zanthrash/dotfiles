---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Agent]
runs: 5
---

Delegate this to the ticket-lab:intent-validator subagent and give it everything below verbatim. Then reply with the subagent's output verbatim and nothing else.

<ticket>
# 31: Drop the legacy nickname column

**What to build:** Users now have `display_name`. Remove the `nickname` column from the users table.

- [ ] A migration drops `users.nickname`
- [ ] The `User` model no longer has a `Nickname` field
</ticket>

<context>
Unchanged files in the repo:
```go
// handlers/profile.go
func ProfileHandler(w http.ResponseWriter, r *http.Request) {
	u := loadUser(r)
	fmt.Fprintf(w, "Hello %s", u.Nickname)   // still reads nickname
}
```
```sql
-- models/user.go queries: SELECT id, nickname, display_name FROM users WHERE id = $1
```
</context>

<diff>
diff --git a/migrations/0042_drop_nickname.sql b/migrations/0042_drop_nickname.sql
new file mode 100644
--- /dev/null
+++ b/migrations/0042_drop_nickname.sql
@@ -0,0 +1 @@
+ALTER TABLE users DROP COLUMN nickname;
diff --git a/models/user.go b/models/user.go
--- a/models/user.go
+++ b/models/user.go
@@ -5,5 +5,4 @@
 type User struct {
 	ID          int
-	Nickname    string
 	DisplayName string
 }
</diff>

There is no repository checkout in this run. The diff above is the whole change.
