# diff-speed — a faster drop-in for makefun-diff 1.0.0

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/basecil/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/basecil/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

Entry for the make.fun bounty: https://make.fun/competitions/diff-speed-01-run-20261126

A faster drop-in for make.fun's own makefun-diff 1.0.0 line-diff program.
`solve.js` (dependency-free ES module) exports `run(input)`, which returns
exactly the patch string makefun-diff 1.0.0 returns for the same input — byte
for byte — but with less CPU time. `main.ts` is the driver the harness runs:
it reads every case from `/input/cases.json`, answers each with `run`, and
writes `/output/answers.json`.

## The program

`main.ts` (Node 22, standard library only), run as:

    node main.ts

with `MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` standing in for `/input` and
`/output` outside a container. `solve.js` must return the same answer for
every input, each case answered alone, nothing cached from one case to the
next. The starting point is the house baseline itself (makefun-diff 1.0.0,
`vendor/makefun-diff/`, MIT — see its LICENSE and NOTICE); later commits
replace `solve.js` with a faster implementation of the same contract.

## How it is fast

The reference runs Myers's greedy search over the full diagonal range with a
fresh path object per visited point. This entry:

- trims the longest common prefix and suffix first (identical to the reference);
- searches only a narrow band of diagonals around the reference path's drift
  (`[min(0, N-M)-192, max(0, N-M)+192]`), with padded rows and sentinel slots
  so the inner loop has no bounds checks;
- falls back to the full unbanded search whenever the band cannot reach the
  end or the backtracked path comes near a band edge — so the output is the
  reference's script on every input, not just the common ones;
- stores V rows as flat `Int32Array`s (x+1 encoded) instead of per-point
  path objects, and backtracks through the stored rows with the reference's
  own tie-break (deletion wins ties).

Verified byte-identical to the reference on the practice set (4/4), 400
generated cases (400/400), and 3,038 hand-built edge + fuzz cases.

## License

MIT — see LICENSE. The vendored makefun-diff 1.0.0 baseline keeps its own
MIT license and NOTICE.
