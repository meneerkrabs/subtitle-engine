export interface CueTimespan {
  startTime: number;
  endTime: number;
}

export interface ShiftResult {
  shiftSec: number;
  /** Peak score divided by the next-best peak outside a ±2s mask. >1.5
   *  is essentially unambiguous; <1.2 means the timeline didn't carry
   *  enough signal to be sure (very short clip, sparse cues). */
  confidence: number;
  score: number;
}

/** Align an external subtitle file to an in-sync reference by brute-
 *  force cross-correlation of their on/off timelines.
 *
 *  Both arrays of cues are projected to a binary "subtitle is showing"
 *  grid at gridMs resolution (default 100 ms — ~10× below the
 *  perceptual threshold for sub drift). For every candidate shift in
 *  ±searchRangeSec we count overlapping bins; the shift that
 *  maximises the count wins.
 *
 *  This is the algorithm alass uses for subtitle-to-subtitle alignment
 *  (without alass's split-penalty DP — that's a future extension for
 *  ad-break-style cuts where one shift isn't enough). Doesn't depend
 *  on cue content, so the reference language doesn't have to match
 *  the external one; we only care that the timing layer is correct.
 *
 *  Returns shiftSec in the convention "positive = move external later
 *  in time" so the caller can feed it straight into a cue-offset bump.
 */
export function findBestShift(
  externalCues: readonly CueTimespan[],
  referenceCues: readonly CueTimespan[],
  opts?: { gridMs?: number; searchRangeSec?: number },
): ShiftResult {
  const gridMs = opts?.gridMs ?? 100;
  const searchSec = opts?.searchRangeSec ?? 60;
  const binsPerSec = 1000 / gridMs;

  if (externalCues.length === 0 || referenceCues.length === 0) {
    return { shiftSec: 0, confidence: 0, score: 0 };
  }

  let maxEnd = 0;
  for (const c of referenceCues) if (c.endTime > maxEnd) maxEnd = c.endTime;
  for (const c of externalCues) if (c.endTime > maxEnd) maxEnd = c.endTime;
  const N = Math.ceil((maxEnd + searchSec + 5) * binsPerSec);

  const ref = new Uint8Array(N);
  for (const c of referenceCues) {
    const s = Math.max(0, Math.floor(c.startTime * binsPerSec));
    const e = Math.min(N, Math.ceil(c.endTime * binsPerSec));
    for (let i = s; i < e; i++) ref[i] = 1;
  }

  // External as sparse list of active bin indices — most cues are short
  // and sparse, so iterating active bins per candidate shift is far
  // cheaper than scanning the full timeline. 2h film ≈ 3k active bins
  // × 1200 shift candidates = 3.6M ops, ~10 ms in JS.
  const extBins: number[] = [];
  for (const c of externalCues) {
    const s = Math.max(0, Math.floor(c.startTime * binsPerSec));
    const e = Math.min(N, Math.ceil(c.endTime * binsPerSec));
    for (let i = s; i < e; i++) extBins.push(i);
  }
  if (extBins.length === 0) return { shiftSec: 0, confidence: 0, score: 0 };

  const searchBins = Math.round(searchSec * binsPerSec);
  const scores = new Int32Array(2 * searchBins + 1);
  for (let s = -searchBins; s <= searchBins; s++) {
    let score = 0;
    for (let k = 0; k < extBins.length; k++) {
      const idx = extBins[k] + s;
      if (idx >= 0 && idx < N && ref[idx]) score++;
    }
    scores[s + searchBins] = score;
  }

  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > bestScore) { bestScore = scores[i]; bestIdx = i; }
  }
  const bestShift = bestIdx - searchBins;

  // Peak prominence: peak / second-best (outside a ±2s mask around
  // the peak). Robust to sub density — both a sparse-but-perfectly-
  // matched timeline and a dense-but-noisy one produce sensible
  // confidence values.
  const maskBins = Math.round(2 * binsPerSec);
  let secondBest = 0;
  for (let i = 0; i < scores.length; i++) {
    if (Math.abs(i - bestIdx) <= maskBins) continue;
    if (scores[i] > secondBest) secondBest = scores[i];
  }
  const confidence = secondBest > 0
    ? bestScore / secondBest
    : (bestScore > 0 ? Infinity : 0);

  return { shiftSec: bestShift / binsPerSec, confidence, score: bestScore };
}

export function cuesAsTimespans(cues: TextTrackCueList | null): CueTimespan[] {
  if (!cues) return [];
  const out: CueTimespan[] = [];
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    out.push({ startTime: c.startTime, endTime: c.endTime });
  }
  return out;
}
