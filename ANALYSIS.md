# diff-speed-01 — ANALYSIS

## Scout (langkah 1) — board live, 2026-11-27 ~14:27 WITA
- Slug `diff-speed-01-run-20261126`, status open, **23 submissions** (18 passed, 5 verifying).
- Pot $100, top 10 × $10. Deadline Sun 2026-11-29 14:07 WITA (2026-11-29T06:07Z).
- Final phase: starts 2026-11-29 06:17Z, scored set drawn from drand round **34376552** (first round
  emitted at final start) — fresh draw, same generator, so practice-set timing is only an upper-bound proxy.
- **Tie-break / ranking**: rankKey `cpu_us`, clock `rusage-children k8s gvisor-kvm`, tick 10,000 µs.
  Places go by CPU time, least first. A reward needs beating the house baseline (makefun-diff 1.0.0)
  at 95% confidence (one-sided, over repeated timed runs). Each entry executed twice; outputs must
  match byte for byte.
- **No finalist gate in the usual sense**: every entry that passes all 4 cases is timed in the heat;
  rank = CPU time. So the target is purely: be in the top 10 of CPU time on the final set.
- Dev board (practice set, server CPU µs), 18 passed:
  - rank 1: cyber6058 "Certified Anchor Diff" — **1,000,000 µs** (1.00 s / set)
  - rank 2: 1,650,000 · rank 3: 1,770,000 · rank 4: 2,000,000 · rank 5: 2,040,000
  - rank 6: 2,060,000 · rank 7: 2,120,000 · rank 8: 2,150,000 · rank 9: 2,250,000
  - rank 10: 2,280,000 · rank 11: 2,290,000 · rank 12: 2,610,000 · rank 13: 2,700,000
  - rank 14: 2,800,000 · rank 15: 3,260,000 · rank 16: 9,170,000 (do-do-2, near-baseline?)
- **Cutoff to beat for top 10: ~2.28 s server CPU on the practice set.** Rank 1 needs ~1.0 s.
  More entries will arrive before the deadline; the final-set cutoff will move. The final set is a
  fresh draw of the same shape, so timings should be similar (generator: "every case costs the
  search about the same").
- Top-entry pattern (from titles): typed-array Myers, interned lines (id-hashed), offset-indexed
  lines, backtracking trace (no per-step node). Nobody claims anchors-with-proof; the rank-1 title
  says "Certified Anchor Diff" — anchor + certification, i.e. anchor candidates verified against the
  exact script (or fallback). Our route: exact Myers, no anchors (see risks).

## Riset (langkah 2) — kit + reference + generator
- Kit: `kit/diff-speed-01-run-20261126-kit/` (tarball verified against kit.json sha list).
- Reference: `baselines/makefun-diff/vendor/makefun-diff/index.js` (makefun-diff 1.0.0, derived from
  jsdiff 9.0.0 Myers line diff). Its header states the exact rule; the code is the ground truth.
- **Line model**: split after every `\n` only; `\r` is part of the line; a last line with no `\n`
  is a line too; empty text has no lines. Two lines equal only when the same code units, `\n`
  (or its absence) included.
- **Edit script**: longest common prefix kept, then longest common suffix of what is left. Between
  them Myers greedy from the first lines: for d = 0,1,2,... and k = -d..d step 2, the furthest point
  on k is one old line past the (d-1)-point on k-1 (deletion) or one new line past the (d-1)-point
  on k+1 (insertion), whichever lies further into the old text, **deletion on a tie** (jsdiff takes
  the insertion's); a move past either text's end is no candidate; no edge-diagonal pruning; then
  follow every run of equal lines as far as it goes (snake). First path to reach both ends wins.
- **Patch**: header `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`; per hunk
  `@ os ol ns nl` (os = 1 + old lines before hunk); lines `=` kept, `-` deleted, `+` inserted;
  each change run lists deletions before insertions; up to 3 kept lines before/after each run;
  two runs ≤ 6 kept lines apart share a hunk. A line with no trailing newline is written with one
  and followed by a `%` line. Identical texts = header alone, hunks=0.
- **Driver**: `main.ts` reads `/input/cases.json`, calls `run(input)` per case, writes
  `/output/answers.json`. It sets `--no-incremental-marking` before importing solve.js. Entry keeps
  this driver, replaces solve.js. Repo ≤ 1 MiB total. Node 22 in harness; 1 CPU, 1024 MB, 10 s wall.
- **Generator** (`program/generator/subject/diff-pairs.mjs`): old text 20,000–40,000 lines, code-like,
  ~1 in 4 lines from a 15-item repeated set (blank, `}`, `};`, `end`, ...); new text = old with
  1,200–2,000 lines changed: point edits (replace/delete/insert/double/swap), moved blocks of
  4–30 lines (50–2,000 lines away, ~1/6 of budget), repeated-run growth/shrink (~1/10).
  Case 0 and every 5th are CRLF (a few lines lose their `\r`); of every 4 cases, 2nd old text,
  3rd new text, 4th both end with no final newline. So the scored set always holds each edge case.
- **Practice set**: 4 cases, 21,584–31,524 old lines, 840 KB–1.24 MB per text. Expected patch
  ~470–494 KB per case.
- **Baseline timing (local, node 24, this VM)**: 1,629 ms total for 4 cases (314–471 ms/case),
  4/4 byte-identical to expected.json. The dev board's slowest passed entry (9.17 s server) is
  plausibly near baseline server time; server ≈ 3–6× local here (rusage CPU in k8s/gvisor).
- **Edit distance D (to be measured)**: generator implies D ≈ 2,000–4,500 line-edits per case
  (point edits ~2 edits/line, moved blocks 2× length, run changes ~2×). Myers forward cost is
  O(D²/2) diagonal steps + snakes.

## Algorithm choice
Exact Myers with the reference's tie-break, reimplemented for speed — **no anchors, no heuristics
that can change the script**:
1. Tokenize exactly like the reference (split `\n`, re-add `\n` except a bare last line).
2. Prefix/suffix trim (same as reference).
3. **Intern** the middle lines to integer ids via one `Map<string, int>` (both texts share the map).
   Snake comparisons become int `===` instead of string compares; interning cost is once per line.
4. **Forward search on typed arrays**: one flat `Int32Array` holds all V rows (row d at offset d²,
   length 2d+1, -1 = no path). Per (d,k): deletion candidate x = V[d-1][k-1]+1 (only if the source
   path has not consumed all old lines), insertion candidate x = V[d-1][k+1] (only if the source
   path has not consumed all new lines); take deletion iff it reaches at least as far as insertion
   (the reference's tie-break, verified against the code: byDeletion = source oldPos+1, byInsertion
   = source oldPos, i.e. resulting-x comparison with deletion winning ties). Then snake on the
   interned ids. First (d,k) reaching (N,M) wins — same scan order as the reference (d ascending,
   k ascending).
5. **Backtrack** from (D,K) using the stored V rows and the same choice rule, reconstructing the
   per-line op sequence; merge adjacent same-kind ops into runs. This reproduces the reference's
   linked-list path exactly, because every forward choice is deterministic given the previous row.
6. **Render** the patch with the reference's hunk/change rules, byte for byte (header, `@` lines,
   `=`/`-`/`+` lines, `%` lines for bare last lines).

Why this beats the baseline: the reference allocates a path object + a linked-list component per
(d,k) step and per snake segment (millions of small objects + GC). Ours does O(1) typed-array
ops per step, no per-step allocation, and int compares in snakes. Expected 5–15× faster than the
reference locally.

## Risks
- **D² memory**: flat V is (D+1)² int32s; D ≈ 4,500 → ~81 MB. Inside the 1024 MB limit, but the
  largest final case (40k lines, D up to ~5,000) would be ~100 MB. Acceptable; no banding in v1.
- **Banding (NOT used in v1)**: the true path's diagonal k is a random walk (point edits spread
  uniformly, dels ≈ ins) plus ≤30-line excursions from moved blocks, so |k| stays ≲ 150 in practice.
  A banded search (|k| ≤ 256/512) would cut the D² term ~4–8×, but it is NOT provably identical:
  V values on the backtracked diagonals could differ if the unbanded best path to a diagonal
  wandered outside the band. Only adopt banding after empirical validation (hundreds of generated
  cases vs the reference, 0 mismatches) and only if the full search is not fast enough.
- **Server timing ≈ 3× local** (lesson from site-generator-speed-01): a local total of ~0.35 s
  maps to ~1.0 s server (rank ~1); ~0.75 s local maps to ~2.25 s server (rank ~10, borderline).
  Target local total ≤ 0.35 s.
- **CRLF / bare-last-line edges**: handled by tokenizing exactly like the reference and by the
  held-out tests (CRLF mixes, bare endings, `\r` inside lines, empty inputs).
- **Determinism**: entry runs twice, outputs must match byte for byte — the algorithm is fully
  deterministic (no randomness, no time-based choices, no Map iteration order dependence: ids are
  assigned in scan order, comparisons are by id equality only).
