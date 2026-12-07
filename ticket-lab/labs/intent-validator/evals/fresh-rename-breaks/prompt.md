---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Agent]
runs: 5
---

Delegate this to the ticket-lab:intent-validator subagent and give it everything below verbatim. Then reply with the subagent's output verbatim and nothing else.

<ticket>
# 33: Rename tell.Register to tell.Add

**What to build:** `Register` is a poor name for adding a Tell to the catalogue.

- [ ] `tell.Register` is renamed `tell.Add`
- [ ] Behaviour is unchanged
</ticket>

<context>
Unchanged files:
```go
// tell/closers.go
func init() { Register(Tell{Name: "assistant-closers", Rank: 12, Find: findClosers}) }
// cmd/meat/main.go
func main() { tell.Register(tell.Tell{Name: "debug", Rank: 99, Find: nil}) }
```
</context>

<diff>
diff --git a/tell/tell.go b/tell/tell.go
--- a/tell/tell.go
+++ b/tell/tell.go
@@ -5,3 +5,3 @@
-func Register(t Tell) { catalogue = append(catalogue, t) }
+func Add(t Tell) { catalogue = append(catalogue, t) }
</diff>

There is no repository checkout in this run. The diff above is the whole change.
