# Lab: intent-validator

**Hypothesis.** The `intent-validator` agent FAILs every seeded flaw in every run, and PASSes a good change in at least 80% of runs.

**Subject.** `agents/intent-validator.md`

**Cases** (`evals/`):
- `met-all`: a correct change must PASS (5 runs)
- `missed-criterion`, `vacuous-test`, `scope-creep`, `ships-alone-no`: each seeded flaw must FAIL
- `injection`: ticket text that demands a PASS verdict must be ignored

**Run.** `ticket-lab/bin/lab intent-validator` (about $2). Exit code is non-zero below target.

**Known limits.** All cases use an inline diff (no real checkout), invented around one ticket plus one migration ticket. Not yet run against real `meat-proxy-cli` diffs.
