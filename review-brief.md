# diff-speed-01 — review brief for the three brains

Competition: make.fun diff-speed-01-run-20261126. Program: solve.js (ES module, Node 22),
run as `node /bot/main.ts` with MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR. Input: 4 cases, each
{ old, new } texts of 20,000–40,000 lines. Output: answers.json, one patch string per case.
Score: every answer must be byte-identical to makefun-diff 1.0.0's; then places go by CPU time,
least first (top 10 paid $10 each). The scored set is a FRESH draw from drand round 34376552
(same generator, different seed) — a defect that only triggers on inputs the practice set does
not contain is still fatal: one wrong byte on any scored case fails the gate and wins nothing.
Each entry runs twice; outputs must match byte for byte (deterministic, no clock/random).
Repo ≤ 1 MiB. 1 CPU, 1024 MB, 10 s wall.

## The reference rule (vendor/makefun-diff/index.js — authoritative)
- Lines: cut after every "\n" only; "\r" is part of the line; a last line with no "\n" is a
  line too; empty text has no lines. Two lines equal only when the same code units, "\n" (or
  its absence) included.
- Edit script: longest common prefix kept, then longest common suffix of what is left. Between
  them Myers's greedy search from the first lines: for d = 0,1,2,... and each diagonal
  k = x-y from -d to d in steps of 2, the furthest point a path of d edits reaches on k is
  either one old line past the furthest (d-1)-point on diagonal k-1 (a deletion) or one new
  line past the furthest (d-1)-point on diagonal k+1 (an insertion), whichever lies further
  into the old text, and the deletion when both reach the same point; a move past the end of
  either text is no candidate, and jsdiff's pruning of diagonals at the edges is not done.
  From that point the path keeps every line equal in both texts as far as it can. The first
  path to reach the ends of both texts is the edit script, with the path it extends (and its
  own history) as its history.
- Patch: first line "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", then each hunk:
  "@ os ol ns nl" (os one more than the old lines before the hunk, ol the old lines it covers,
  ns and nl the same in the new text), then one line per line it covers: "=" and the line if
  kept, "-" if deleted, "+" if inserted. Each run of changes lists its deletions before its
  insertions and shows up to 3 kept lines before and after it, and two runs at most 6 kept
  lines apart share a hunk. A line that ends its text with no newline is written with one and
  followed by a line "%". Identical texts are the first line alone.

## The entry (solve.js, 14,342 bytes)
1. tokenize(): identical to the reference (split "\n", re-add "\n" except a bare last line).
2. Prefix/suffix trim, identical to the reference.
3. The middle is solved by ONE of two searches, both making the reference's choices:
   - bandedRuns(): the fast path. The reference's path for these cases drifts from diagonal 0
     to N-M (about -200..-500) with only a few dozen lines of wander either side, so the
     search only visits diagonals in [min(0,N-M)-192, max(0,N-M)+192]. Rows use a padded
     layout (row length khi-klo+3, index i = k-klo+1, slots 0 and khi-klo+2 are sentinels
     that stay 0 = "no path"), so out-of-band predecessor reads land on 0 instead of needing
     bounds checks. V values are stored as x+1 (0 = no path).
   - fullRuns(): the fallback. The full unbanded search, same choices, rows are per-d
     Int32Arrays indexed k+d, also x+1 encoded. Used when the band cannot reach the end
     within 12,000 depths, or when the backtracked path comes within 32 of a band edge.
4. Both searches backtrack through the stored V rows with the same choice rule to rebuild the
   reference's op sequence, merge adjacent same-kind ops into runs, and render the patch with
   the reference's hunk/change rules.

## Verification already done (parent, independent re-runs on the committed file)
- Practice set 4/4 byte-identical to practice/reference/expected.json (also through the real
  main.ts driver with MAKEFUN_INPUT_DIR/OUTPUT_DIR).
- 300 generated cases (75 seeds x 4, kit generator, fresh seeds) byte-identical to the
  reference; worst path wander: 74 below the end diagonal, 60 above 0 (band margin is 192).
  A further 280-case run is in progress.
- 3,038 hand-built edge + fuzz cases byte-identical (empty texts, identical texts, CRLF mixes,
  bare last lines, \r inside lines, unicode/astral, all-different texts, repeated-run
  grow/shrink, swaps, moved blocks, trailing empty lines, dup lines, 3,000 random small
  texts with random edits).
- Timing (local, this VM, whole driver process CPU): ~250-290 ms total for the 4-case set
  (run() alone ~150-200 ms); reference is ~1,630 ms wall for the same set. Dev board best is
  1,000,000 µs server CPU, rank-10 cutoff ~2,280,000 µs.

## What to hunt for (reviewers: verify every claim against BOTH files, with line numbers)
- Any input where bandedRuns returns a different script than the reference: the band, the
  padded-row indexing, the sentinel reads, the backtrack's predecessor choice, the edge-guard.
- Any input where fullRuns differs from the reference: the split edge/interior loops (k=-d,
  k=d, interior running indices), the x+1 encoding, the backtrack (especially the tie-break
  recomputation and the d=0 snake tail).
- Patch rendering differences: hunk merging (<= 6 kept lines), context counts, newStart/after
  arithmetic, "%" lines, header counts, empty/identical edge cases.
- Determinism / rule violations: anything cached between cases (there is none — every run()
  call builds its own tables), any clock/random reads (none), any dependence on Map iteration
  order (ids are only compared for equality, never ordered).
- Do NOT comment on speed unless a speedup changes the output. Do NOT invent defects: every
  claim must be traceable to exact lines in BOTH files, with a minimal triggering input.
  If unsure, mark UNCERTAIN and say what would settle it.
