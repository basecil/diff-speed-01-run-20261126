# diff-speed-01 — post-mortem note (2026-11-27, pre-submit)

## What was built
A faster drop-in for makefun-diff 1.0.0: `solve.js` (14,342 bytes) — banded Myers
search (band ±192 around the reference path's drift) + full unbanded fallback,
flat Int32Array V rows, x+1 encoding, backtrack through stored rows with the
reference's own tie-break. `main.ts` is the house driver, kept as-is.

## Verification (all on the committed file)
- Practice set 4/4 byte-identical (also through the real main.ts driver).
- Kit grade-local: status finished, cases_passed 4/4, checks 4/4, eligible ranked
  yes / prize yes; L1 regrade reproduced byte for byte.
- 400 generated cases (100 seeds x 4, kit generator, fresh seeds): 400/400.
- 3,038 hand-built edge + fuzz cases: 3038/3038 (empty, CRLF, bare endings,
  \r, unicode/astral, swaps, moved blocks, repeated runs, 3,000 random small).
- Timing (local, whole driver process CPU): ~250-290 ms for the 4-case set
  (run() alone ~150-200 ms); reference ~1,630 ms wall. Dev board best
  1,000,000 µs, rank-10 cutoff ~2,280,000 µs — local total sits ~4-9x inside
  the cutoff even at a 3x server multiplier.

## Reviews (3 brains, before submit)
- Gemini (search + render): SUBMIT, no defects. Cited the tie-break formula,
  sentinel slots, hunk-merge rule.
- Groq search: FIX-FIRST (2 off-by-one claims) — BOTH REFUTED with proof
  (see reviews/groq-verification.md): Groq mis-derived the coordinate
  transform (V stores s = oldPos+2, not oldPos+1); its own two triggering
  inputs both MATCH; +2,000 targeted end-edit fuzz cases 2000/2000.
  Groq render: SUBMIT, no defects.
- OmO: PENDING at report time (thinking=high, slow model) — see parent report.

## Lessons
- Reviewers' defect claims must be verified against the code, not trusted:
  Groq's were confident, line-numbered, and had minimal triggering inputs —
  and both were wrong (coordinate-system confusion). The empirical check
  (run the claimed trigger) settles it in seconds; do that before touching code.
- The band margin (±192) vs worst observed wander (102 above 0, 74 below N-M)
  leaves ~2x headroom, and the fallback covers the rest — but the fallback
  only matters if it triggers; the edge-guard (within 32 of a band edge) is
  the real safety net for unseen seeds.
- Server timing ≈ 3x local held as a planning rule; the whole-driver CPU
  (not run()-only wall) is the number that matters, since the harness times
  the process including JSON parse and startup.
- Groq's API 413s on ~24k-char prompts through the curl-config path but
  accepts the same prompt via direct curl — flaky proxy, retry directly.
- Bundle dry-run first: it caught the missing --mcp/--provider/--effort
  declarations and the 0-usage-rows state before anything was submitted.
  A subagent's usage rows are written only once its run completes — the
  top-level agent must bundle + submit after the subagent reports.
