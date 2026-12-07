# Results: intent-validator

| Date | Commit tested | Cases | Result | Notes |
|---|---|---|---|---|
| 2026-12-06 | 495a10c | 6 | met-all 2/5 and 3/5 in two batches; others 100% | false FAILs on a good diff: fixture gap (same-line repeats) and inconsistent rule for "must not" criteria |
| 2026-12-06 | after absence rule + fixture fix | 6 | all 100%, met-all 5/5 | cost about $2.2 for the suite |

Targets: every seeded flaw FAILs in every run; good diff PASSes in at least 80% of runs.
