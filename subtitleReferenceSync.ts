/** Conservative affine timing fit. Provider references must be supplied by their
 * owning playback session, never inferred from an arbitrary DOM TextTrack.
 * Derived from the official-browser bridge's subtitle timing fit. This adjusts
 * offset and speed only; it does not prove identical edits or repair cuts. */
export type SubtitleTimingFit = { scale: number; shiftSec: number; matched: number; share: number; confidence: number };
const MIN_CUES = 30;
const MAX_CUES = 6000;
const MAX_COMPARISONS = 1_000_000;
const RANGE = 180;
const BIN = 0.2;
const TOLERANCE = 0.3;
const FACTORS = [1, 25 / 23.976, 23.976 / 25, 24 / 23.976, 23.976 / 24];

function sortedStarts(values: readonly number[]): number[] {
  if (values.length > MAX_CUES) return [];
  return [...new Set(values.filter(v => Number.isFinite(v) && v >= 0 && v <= 86400))].sort((a, b) => a - b);
}
function nearest(sorted: readonly number[], value: number): number {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < value) lo = mid + 1; else hi = mid; }
  let delta = lo < sorted.length ? sorted[lo] - value : Infinity;
  if (lo > 0 && Math.abs(value - sorted[lo - 1]) < Math.abs(delta)) delta = sorted[lo - 1] - value;
  return delta;
}

/** Evidence is one-to-one: split cues cannot reuse one reference timestamp to
 * inflate the match count. With sorted times, the first feasible pair gives a
 * maximum-cardinality matching inside the tolerance in linear time. This only
 * scores the existing affine transform; it does not refit or change timestamps. */
function independentMatches(candidate: readonly number[], reference: readonly number[], scale: number, shiftSec: number): number[] {
  const matched: number[] = [];
  let c = 0, r = 0;
  while (c < candidate.length && r < reference.length) {
    const delta = reference[r] - (scale * candidate[c] + shiftSec);
    if (delta < -TOLERANCE) r++;
    else if (delta > TOLERANCE) c++;
    else { matched.push(candidate[c]); c++; r++; }
  }
  return matched;
}

export function fitSubtitleTimings(candidate: readonly number[], reference: readonly number[]): SubtitleTimingFit | null {
  const cand = sortedStarts(candidate), ref = sortedStarts(reference);
  if (cand.length < MIN_CUES || ref.length < MIN_CUES) return null;
  const bins = Math.round(2 * RANGE / BIN) + 1;
  let best: SubtitleTimingFit | null = null;
  let comparisons = 0;
  for (const factor of FACTORS) {
    const histogram = new Float64Array(bins);
    let first = 0, votes = 0;
    for (const c of cand) {
      const t = c * factor;
      while (first < ref.length && ref[first] < t - RANGE) first++;
      for (let j = first; j < ref.length && ref[j] <= t + RANGE; j++) {
        if (++comparisons > MAX_COMPARISONS) return null;
        histogram[Math.round((ref[j] - t + RANGE) / BIN)]++; votes++;
      }
    }
    let peak = 0, at = 0;
    for (let i = 0; i < bins; i++) {
      const sum = histogram[i] + (histogram[i - 1] || 0) + (histogram[i + 1] || 0);
      if (sum > peak) { peak = sum; at = i; }
    }
    const confidence = peak / Math.max(3 * votes / bins, 1e-9);
    let scale = factor, shiftSec = at * BIN - RANGE;
    for (const tolerance of [0.6, TOLERANCE, TOLERANCE]) {
      let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
      for (const c of cand) {
        const t = scale * c + shiftSec, d = nearest(ref, t);
        if (Math.abs(d) > tolerance) continue;
        n++; sx += c; sy += t + d; sxx += c * c; sxy += c * (t + d);
      }
      if (n < MIN_CUES) break;
      const denominator = n * sxx - sx * sx;
      let slope = denominator > 0 ? (n * sxy - sx * sy) / denominator : scale;
      if (!(Math.abs(slope / factor - 1) <= 0.002)) slope = scale;
      shiftSec = (sy - slope * sx) / n; scale = slope;
    }
    const matched = independentMatches(cand, ref, scale, shiftSec).length;
    // Keep the shorter-track denominator for legitimate split/merged cues.
    // Both arrays contain distinct valid starts; one-to-one evidence bounds
    // matched <= min(counts), so share is always in [0, 1].
    const share = matched / Math.min(cand.length, ref.length);
    if (!best || share > best.share) best = { scale, shiftSec, matched, share, confidence };
  }
  if (!best || best.matched < MIN_CUES || best.share < 0.35 || best.confidence < 2) return null;
  // A short excerpt or a good fit confined to one side of a cut is not enough.
  // Require evidence across all four quarters of the candidate timeline. This
  // deliberately prefers an honest warning to a partly-correct retiming.
  const span = cand[cand.length - 1] - cand[0];
  if (span < 120) return null;
  const evidence = independentMatches(cand, ref, best.scale, best.shiftSec);
  for (let quarter = 0; quarter < 4; quarter++) {
    const lo = cand[0] + span * quarter / 4;
    const hi = cand[0] + span * (quarter + 1) / 4;
    const sample = cand.filter(c => c >= lo && (quarter === 3 ? c <= hi : c < hi));
    if (sample.length < 5) return null;
    const matched = evidence.filter(c => c >= lo && (quarter === 3 ? c <= hi : c < hi));
    if (matched.length < 5 || matched.length / sample.length < 0.35) return null;
  }
  return best;
}

const clock = (raw: string): number | null => {
  const match = raw.trim().match(/^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{1,3})$/);
  if (!match) return null;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(`0.${match[4]}`);
};
/** Timing-only VTT/SRT/TTML parser; unknown timelines are rejected. */
export function subtitleDocumentStarts(text: string): number[] {
  if (!text || text.length > 2000000 || /X-TIMESTAMP-MAP/i.test(text)) return [];
  const starts: number[] = [];
  if (/<(?:tt:)?tt[\s>]/.test(text.slice(0, 4000))) {
    const head = text.slice(0, 4000);
    const tickRate = Number(head.match(/tickRate=["'](\d+)["']/)?.[1] || 0);
    const frameRate = Number(head.match(/frameRate=["'](\d+)["']/)?.[1] || 30);
    // Relative container timing needs a full TTML parser; never assume absolute.
    if (/<(?:tt:)?(?:body|div)\b[^>]*\b(?:begin|end|dur)\s*=/.test(text)) return [];
    const paragraph = /<(?:tt:)?p\b[^>]*?\sbegin=["']([^"']+)["']/g;
    let match: RegExpExecArray | null;
    while ((match = paragraph.exec(text))) {
      const value = match[1], offset = value.match(/^([\d.]+)(h|m|s|ms|f|t)$/);
      const n = offset ? Number(offset[1]) : 0;
      const stamp = value.match(/^(\d+):(\d{2}):(\d{2})(?:([.,]\d+)|:(\d+))?$/);
      const seconds = offset ? ({ h: n * 3600, m: n * 60, s: n, ms: n / 1000, f: n / frameRate, t: tickRate ? n / tickRate : NaN }[offset[2]])
        : stamp ? Number(stamp[1]) * 3600 + Number(stamp[2]) * 60 + Number(stamp[3]) + (stamp[4] ? Number(stamp[4].replace(',', '.')) : Number(stamp[5] || 0) / frameRate) : NaN;
      if (typeof seconds === 'number' && Number.isFinite(seconds)) starts.push(seconds);
      if (starts.length > MAX_CUES) return [];
    }
  } else {
    for (const line of text.split(/\r?\n/)) {
      if (!line.includes('-->')) continue;
      const value = clock(line.split('-->')[0]);
      if (value !== null) starts.push(value);
      if (starts.length > MAX_CUES) return [];
    }
  }
  return sortedStarts(starts);
}

function timestamp(time: number): string {
  const ms = Math.max(0, Math.round(time * 1000));
  return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms / 60000) % 60).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
/** Preserve cue payload, IDs, settings and styling; change only VTT timestamps. */
export function retimeSubtitleVtt(text: string, fit: SubtitleTimingFit): string {
  return text.replace(/^([\t ]*)([\d:]+[.,]\d{1,3})([\t ]+-->[\t ]+)([\d:]+[.,]\d{1,3})(.*)$/gm,
    (line, pad: string, from: string, arrow: string, to: string, settings: string) => {
      const start = clock(from), end = clock(to);
      if (start === null || end === null || end <= start) return line;
      return `${pad}${timestamp(fit.scale * start + fit.shiftSec)}${arrow}${timestamp(fit.scale * end + fit.shiftSec)}${settings}`;
    });
}
