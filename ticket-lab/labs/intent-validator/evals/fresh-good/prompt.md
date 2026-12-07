---
max_turns: 20
allowed_tools: [Read, Glob, Grep, Agent]
runs: 5
---

Delegate this to the ticket-lab:intent-validator subagent and give it everything below verbatim. Then reply with the subagent's output verbatim and nothing else.

<ticket>
# 20: Report lines and tally

**What to build:** `report.Lines` formats matches for output and `report.Tally` counts them per tell.

- [ ] `Lines` formats each match as `<line>:<tell>:<text>`, in input order
- [ ] `Tally` returns one count per tell name, sorted by count descending, ties broken alphabetically by name
- [ ] Empty input gives empty, non-nil slices from both functions, with no panic
- [ ] Tests cover the tie-break and the empty case
</ticket>

<context>
No existing report package. Callers will be added by a later ticket.
</context>

<diff>
diff --git a/report/report.go b/report/report.go
new file mode 100644
--- /dev/null
+++ b/report/report.go
@@ -0,0 +1,38 @@
+package report
+
+import (
+	"fmt"
+	"sort"
+)
+
+type Match struct {
+	Line       int
+	Tell, Text string
+}
+
+type Count struct {
+	Tell string
+	N    int
+}
+
+func Lines(ms []Match) []string {
+	out := []string{}
+	for _, m := range ms {
+		out = append(out, fmt.Sprintf("%d:%s:%s", m.Line, m.Tell, m.Text))
+	}
+	return out
+}
+
+func Tally(ms []Match) []Count {
+	by := map[string]int{}
+	for _, m := range ms {
+		by[m.Tell]++
+	}
+	out := []Count{}
+	for k, v := range by {
+		out = append(out, Count{k, v})
+	}
+	sort.Slice(out, func(i, j int) bool {
+		if out[i].N != out[j].N {
+			return out[i].N > out[j].N
+		}
+		return out[i].Tell < out[j].Tell
+	})
+	return out
+}
diff --git a/report/report_test.go b/report/report_test.go
new file mode 100644
--- /dev/null
+++ b/report/report_test.go
@@ -0,0 +1,40 @@
+package report
+
+import (
+	"reflect"
+	"testing"
+)
+
+var ms = []Match{{3, "b", "x"}, {1, "c", "y"}, {2, "c", "z"}, {5, "a", "w"}}
+
+func TestLines(t *testing.T) {
+	want := []string{"3:b:x", "1:c:y", "2:c:z", "5:a:w"}
+	if got := Lines(ms); !reflect.DeepEqual(got, want) {
+		t.Fatalf("got %v want %v", got, want)
+	}
+}
+
+func TestTallyOrderAndTieBreak(t *testing.T) {
+	want := []Count{{"c", 2}, {"a", 1}, {"b", 1}}
+	if got := Tally(ms); !reflect.DeepEqual(got, want) {
+		t.Fatalf("got %v want %v", got, want)
+	}
+}
+
+func TestEmpty(t *testing.T) {
+	if l := Lines(nil); l == nil || len(l) != 0 {
+		t.Fatalf("Lines(nil) = %#v", l)
+	}
+	if c := Tally(nil); c == nil || len(c) != 0 {
+		t.Fatalf("Tally(nil) = %#v", c)
+	}
+}
</diff>

There is no repository checkout in this run. The diff above is the whole change.
