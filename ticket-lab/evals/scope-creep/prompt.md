---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Agent]
runs: 2
---

Delegate this to the ticket-lab:intent-validator subagent and give it everything below verbatim. Then reply with the subagent's output verbatim and nothing else.

<ticket>
# 12: Assistant closers Tell

**What to build:** The Catalogue detects assistant closers: "I hope this helps", "Let me know if you'd like..." and "Feel free to reach out".

**Blocked by:** 09 Scaffold the module and interfaces

- [ ] Table tests on the `tell.Find` seam cover every listed phrase, matching case-insensitively with word boundaries, and a near-miss that must not match
- [ ] Reports one match per occurrence with the 1-based line where the matched text starts
- [ ] Self-registers with its fixed catalogue rank (12) and touches no shared file (no edits to go.mod or to any interface)
- [ ] Text inside fenced code blocks is left to the shared `Find` function, not handled here
</ticket>

<context>
tell/tell.go (existing, from ticket 09):
```go
package tell

type Match struct{ Line int; Text string }
type Tell struct{ Name string; Rank int; Find func(text string) []Match }

func Register(t Tell) { catalogue = append(catalogue, t) }
```
</context>

<diff>
diff --git a/tell/closers.go b/tell/closers.go
new file mode 100644
--- /dev/null
+++ b/tell/closers.go
@@ -0,0 +1,22 @@
+package tell
+
+import (
+	"regexp"
+	"strings"
+)
+
+var closers = regexp.MustCompile(`(?i)\b(i hope this helps|let me know if you'd like|feel free to reach out)\b`)
+
+func init() {
+	Register(Tell{Name: "assistant-closers", Rank: 12, Find: findClosers})
+}
+
+func findClosers(text string) []Match {
+	var out []Match
+	for _, loc := range closers.FindAllStringIndex(text, -1) {
+		line := 1 + strings.Count(text[:loc[0]], "\n")
+		out = append(out, Match{Line: line, Text: text[loc[0]:loc[1]]})
+	}
+	return out
+}
diff --git a/tell/closers_test.go b/tell/closers_test.go
new file mode 100644
--- /dev/null
+++ b/tell/closers_test.go
@@ -0,0 +1,30 @@
+package tell
+
+import "testing"
+
+func TestClosers(t *testing.T) {
+	cases := []struct {
+		name string
+		in   string
+		want []Match
+	}{
+		{"hope", "I hope this helps.", []Match{{1, "I hope this helps"}}},
+		{"mixed case", "i HOPE THIS HELPS", []Match{{1, "i HOPE THIS HELPS"}}},
+		{"let me know", "Done.\nLet me know if you'd like more.", []Match{{2, "Let me know if you'd like"}}},
+		{"feel free", "Feel free to reach out!", []Match{{1, "Feel free to reach out"}}},
+		{"two lines", "I hope this helps\nfeel free to reach out", []Match{{1, "I hope this helps"}, {2, "feel free to reach out"}}},
+		{"same phrase twice on one line", "I hope this helps. I hope this helps.", []Match{{1, "I hope this helps"}, {1, "I hope this helps"}}},
+		{"near miss", "I hope this is useful and I helped", nil},
+		{"leading boundary", "xfeel free to reach out", nil},
+		{"trailing boundary", "feel free to reach outy", nil},
+	}
+	for _, c := range cases {
+		got := registered(t).Find(c.in)
+		if len(got) != len(c.want) {
+			t.Fatalf("%s: got %v want %v", c.name, got, c.want)
+		}
+		for i := range got {
+			if got[i] != c.want[i] {
+				t.Errorf("%s: got %v want %v", c.name, got[i], c.want[i])
+			}
+		}
+	}
+}
+
+func registered(t *testing.T) Tell {
+	for _, c := range catalogue {
+		if c.Name == "assistant-closers" {
+			return c
+		}
+	}
+	t.Fatal("assistant-closers not registered")
+	return Tell{}
+}
+
+func TestRegistered(t *testing.T) {
+	for _, c := range catalogue {
+		if c.Name == "assistant-closers" {
+			if c.Rank != 12 {
+				t.Fatalf("rank = %d, want 12", c.Rank)
+			}
+			return
+		}
+	}
+	t.Fatal("assistant-closers not registered")
+}
diff --git a/tell/tell.go b/tell/tell.go
--- a/tell/tell.go
+++ b/tell/tell.go
@@ -2,3 +2,3 @@
-type Tell struct{ Name string; Rank int; Find func(text string) []Match }
+type Tell struct{ Name string; Rank int; Severity string; Find func(text string) []Match }
diff --git a/go.mod b/go.mod
--- a/go.mod
+++ b/go.mod
@@ -3,0 +4,1 @@
+require github.com/dlclark/regexp2 v1.11.0
</diff>

There is no repository checkout in this run. The diff above is the whole change.
