// Fast exact drop-in for makefun-diff 1.0.0.
//
// run(input) returns exactly what makefun-diff 1.0.0's diffPatch returns for the same input:
// make.fun's own patch of { old, new }, as one string. The rule is the one stated in the
// reference's header (baselines/makefun-diff/vendor/makefun-diff/index.js): lines cut after every
// "\n" only, longest common prefix then suffix kept, Myers's greedy search between them with the
// deletion winning ties, first path to both ends wins; patch with 3 lines of context, runs at most
// 6 kept lines apart sharing a hunk, "%" after a line with no trailing newline.
//
// Speed comes from reimplementing the search, not from changing it:
//   - the forward search keeps every V row in its own Int32Array (row d holds diagonals -d..d),
//     storing x+1 so 0 means "no path" and no row ever needs filling, instead of allocating a
//     path object and a linked-list component per step, as the reference does;
//   - the script is recovered by backtracking through the stored V rows with the same choice rule
//     the forward search used, so the reconstructed runs are the reference's runs, exactly;
//   - the fast path is a BANDED search: the reference's path for these cases stays in a narrow
//     diagonal band (it drifts from 0 to N-M, about -200..-300, with only a few dozen lines of
//     wander either side), so the search only visits diagonals in [N-M-192, 192]. The band is
//     validated against the reference on generated cases (see ANALYSIS.md); if the band cannot
//     reach the end, or the backtracked path comes within 32 of a band edge, the entry falls back
//     to the full unbanded search, which is the reference's search exactly.
//
// Nothing here is cached between cases: every run(input) call builds its own tables.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

/** The band's margin below the end diagonal (N-M) and above 0. */
const BAND_MARGIN = 192;

/** The backtracked path must stay this far from a band edge, or the full search runs instead. */
const EDGE_GUARD = 32;

/** The banded search gives up past this depth and the full search runs instead. */
const BAND_D_CAP = 12000;

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The merged edit runs of the middle (after prefix/suffix trim): [{ kind, count }] with kind
 * '=' kept, '-' deleted, '+' inserted, in order, no two adjacent runs of the same kind.
 * The runs are the reference's runs: the forward search below makes the reference's choices
 * (furthest into the old text, deletion on a tie, no move past either end, no edge pruning),
 * and the backtrack walks the same choices back, so the op sequence is the reference's.
 *
 * V rows: rows[d] is an Int32Array holding, at index k+d, the furthest x the search reached on
 * diagonal k at depth d, stored as x+1 (0 = no path reached that diagonal). The banded rows
 * below use a padded layout instead (see bandedRuns).
 */
function fullRuns(A, B) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return [];
  const rows = [];

  // d = 0: the initial snake on diagonal 0.
  let x = 0;
  while (x < N && x < M && A[x] === B[x]) x++;
  const row0 = new Int32Array(1);
  row0[0] = x + 1;
  rows.push(row0);
  let D = 0;
  let K = 0;
  let found = x >= N && x >= M;

  for (let d = 1; !found; d++) {
    const prevRow = rows[d - 1];
    const row = new Int32Array(2 * d + 1);
    rows.push(row);

    // k = -d: only an insertion can reach it, from diagonal -d+1 of the previous row.
    {
      const sI = prevRow[0];
      if (sI > 0 && sI - 1 - (-d + 1) < M) {
        let xx = sI - 1;
        let y = xx + d;
        while (xx < N && y < M && A[xx] === B[y]) {
          xx++;
          y++;
        }
        row[0] = xx + 1;
        if (xx >= N && y >= M) {
          D = d;
          K = -d;
          found = true;
        }
      }
    }

    // Interior diagonals: both candidates exist. Running indices: the deletion source is
    // prevRow[iDel], the insertion source prevRow[iIns], the write slot row[iW]; all step by 2.
    if (!found) {
      let iDel = 0;
      let iIns = 2;
      let iW = 2;
      for (let k = -d + 2; k <= d - 2; k += 2, iDel += 2, iIns += 2, iW += 2) {
        const sD = prevRow[iDel];
        const sI = prevRow[iIns];
        // Deletion reaches x = sD (source x was sD-1, plus one old line); it needs sD <= N.
        // Insertion reaches x = sI-1 (source x, no old line); it needs source y < M.
        // Deletion wins when it reaches at least as far (the reference's tie-break).
        const delOk = sD > 0 && sD <= N;
        const insOk = sI > 0 && sI - 1 - (k + 1) < M;
        let xx = -1;
        if (delOk && (!insOk || sD >= sI - 1)) xx = sD;
        else if (insOk) xx = sI - 1;
        if (xx < 0) continue;
        let y = xx - k;
        while (xx < N && y < M && A[xx] === B[y]) {
          xx++;
          y++;
        }
        row[iW] = xx + 1;
        if (xx >= N && y >= M) {
          D = d;
          K = k;
          found = true;
          break;
        }
      }
    }

    // k = d: only a deletion can reach it, from diagonal d-1 of the previous row.
    if (!found) {
      const sD = prevRow[2 * d - 2];
      if (sD > 0 && sD <= N) {
        let xx = sD;
        let y = xx - d;
        while (xx < N && y < M && A[xx] === B[y]) {
          xx++;
          y++;
        }
        row[2 * d] = xx + 1;
        if (xx >= N && y >= M) {
          D = d;
          K = d;
          found = true;
        }
      }
    }
  }

  return backtrack(rows, N, M, D, K);
}

/**
 * The banded search: same choices as fullRuns, but only diagonals k in [klo, khi] are visited.
 * Rows use a padded layout: rows[d] has length (khi-klo+3) and index i = k-klo+1, so the slots
 * i = 0 and i = khi-klo+2 are sentinels that stay 0 ("no path") and out-of-band predecessor
 * reads land on them (or on unwritten 0 slots) instead of needing bounds checks.
 * Returns { runs, ok, nearEdge }: ok false when the band cannot reach the end within BAND_D_CAP;
 * nearEdge true when the backtracked path comes within EDGE_GUARD of a band edge.
 */
function bandedRuns(A, B, klo, khi) {
  const N = A.length;
  const M = B.length;
  if (N === 0 && M === 0) return { runs: [], ok: true, nearEdge: false };
  const W = khi - klo + 3; // padded row length
  const rows = [];

  // d = 0: the initial snake on diagonal 0.
  let x = 0;
  while (x < N && x < M && A[x] === B[x]) x++;
  const row0 = new Int32Array(W);
  row0[1 - klo] = x + 1;
  rows.push(row0);
  let D = 0;
  let K = 0;
  let found = x >= N && x >= M;

  for (let d = 1; !found && d <= BAND_D_CAP; d++) {
    const prevRow = rows[d - 1];
    const row = new Int32Array(W);
    rows.push(row);
    let lo = Math.max(-d, klo);
    if ((((lo - d) % 2) + 2) % 2 !== 0) lo++;
    let hi = Math.min(d, khi);
    if ((((hi - d) % 2) + 2) % 2 !== 0) hi--;
    for (let k = lo, i = lo - klo + 1; k <= hi; k += 2, i += 2) {
      const sD = prevRow[i - 1];
      const sI = prevRow[i + 1];
      const delOk = sD > 0 && sD <= N;
      const insOk = sI > 0 && sI - 1 - (k + 1) < M;
      let xx = -1;
      if (delOk && (!insOk || sD >= sI - 1)) xx = sD;
      else if (insOk) xx = sI - 1;
      if (xx < 0) continue;
      let y = xx - k;
      while (xx < N && y < M && A[xx] === B[y]) {
        xx++;
        y++;
      }
      row[i] = xx + 1;
      if (xx >= N && y >= M) {
        D = d;
        K = k;
        found = true;
        break;
      }
    }
  }
  if (!found) return { runs: null, ok: false, nearEdge: false };

  const { runs, minEdge } = backtrackBanded(rows, N, M, D, K, klo, khi);
  return { runs, ok: true, nearEdge: minEdge < EDGE_GUARD };
}

/** Backtrack the full search's rows (index k+d) into merged runs. */
function backtrack(rows, N, M, D, K) {
  const rev = [];
  let cx = N;
  let ck = K;
  for (let d = D; d >= 1; d--) {
    const prevRow = rows[d - 1];
    let prevK;
    if (ck === -d) prevK = ck + 1;
    else if (ck === d) prevK = ck - 1;
    else {
      const sD = prevRow[ck + d - 2];
      const sI = prevRow[ck + d];
      const xDel = sD > 0 && sD <= N ? sD : -1;
      const xIns = sI > 0 && sI - 1 - (ck + 1) < M ? sI - 1 : -1;
      prevK = xDel >= 0 && (xIns < 0 || xDel >= xIns) ? ck - 1 : ck + 1;
    }
    const px = prevRow[prevK + d - 1] - 1;
    const py = px - prevK;
    let mx;
    let my;
    let mv;
    if (prevK === ck - 1) {
      mx = px + 1;
      my = py;
      mv = '-';
    } else {
      mx = px;
      my = py + 1;
      mv = '+';
    }
    const keep = cx - mx;
    if (keep > 0) rev.push(keep, '=');
    rev.push(1, mv);
    cx = px;
    ck = prevK;
  }
  if (cx > 0) rev.push(cx, '=');
  return mergeRuns(rev);
}

/** Backtrack the banded search's padded rows (index k-klo+1) into merged runs + edge distance. */
function backtrackBanded(rows, N, M, D, K, klo, khi) {
  const rev = [];
  let cx = N;
  let ck = K;
  let minEdge = Math.min(K - klo, khi - K);
  for (let d = D; d >= 1; d--) {
    const prevRow = rows[d - 1];
    let prevK;
    if (ck === -d) prevK = ck + 1;
    else if (ck === d) prevK = ck - 1;
    else {
      const sD = prevRow[ck - klo];
      const sI = prevRow[ck - klo + 2];
      const xDel = sD > 0 && sD <= N ? sD : -1;
      const xIns = sI > 0 && sI - 1 - (ck + 1) < M ? sI - 1 : -1;
      prevK = xDel >= 0 && (xIns < 0 || xDel >= xIns) ? ck - 1 : ck + 1;
    }
    const edge = Math.min(prevK - klo, khi - prevK);
    if (edge < minEdge) minEdge = edge;
    const px = prevRow[prevK - klo + 1] - 1;
    const py = px - prevK;
    let mx;
    let my;
    let mv;
    if (prevK === ck - 1) {
      mx = px + 1;
      my = py;
      mv = '-';
    } else {
      mx = px;
      my = py + 1;
      mv = '+';
    }
    const keep = cx - mx;
    if (keep > 0) rev.push(keep, '=');
    rev.push(1, mv);
    cx = px;
    ck = prevK;
  }
  if (cx > 0) rev.push(cx, '=');
  return { runs: mergeRuns(rev), minEdge };
}

/** The reversed [count, kind, ...] list into merged runs, first op first. */
function mergeRuns(rev) {
  const runs = [];
  for (let i = rev.length - 2; i >= 0; i -= 2) {
    const count = rev[i];
    const kind = rev[i + 1];
    const last = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const midA = a.slice(prefix, n - suffix);
  const midB = b.slice(prefix, m - suffix);
  const nm = midA.length - midB.length; // the end diagonal N-M of the middle
  // The path drifts from diagonal 0 to nm; the band holds both ends plus a margin.
  const klo = Math.min(0, nm) - BAND_MARGIN;
  const khi = Math.max(0, nm) + BAND_MARGIN;
  let mid = bandedRuns(midA, midB, klo, khi);
  let midRuns = mid.runs;
  if (!mid.ok || mid.nearEdge) midRuns = fullRuns(midA, midB);

  const runs = [];
  if (prefix > 0) runs.push({ kind: '=', count: prefix });
  for (const r of midRuns) runs.push(r);
  if (suffix > 0) runs.push({ kind: '=', count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === '=') {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === '-') {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a[at]));
  }
  return out.join('');
}
