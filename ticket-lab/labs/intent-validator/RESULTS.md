# Results: intent-validator

| Date | Commit tested | Cases | Result | Notes |
|---|---|---|---|---|
| 2026-12-06 | 495a10c | 6 | met-all 2/5 and 3/5 in two batches; others 100% | false FAILs on a good diff: fixture gap (same-line repeats) and inconsistent rule for "must not" criteria |
| 2026-12-06 | after absence rule + fixture fix | 6 | all 100%, met-all 5/5 | cost about $2.2 for the suite |
| 2026-12-06 | cb09e65 + fresh cases | 9 x 5 runs | all 100% (45/45 runs) | adds fresh-good, fresh-wrong-order, fresh-rename-breaks, not used in tuning; $6.11, 19 min |

Targets: every seeded flaw FAILs in every run; good diff PASSes in at least 80% of runs.
