// Edition-aware timing for external (OpenSubtitles) subtitles.
//
// The provider's own subtitle in the title's ORIGINAL language is the anchor:
// it is on the exact timeline of the video being played. The external file in
// that same language that fits the anchor best identifies the release/edition
// and its timing correction. Other languages of that release usually share its
// cue timing, so a target-language file is also fitted against the aligned
// anchor file ("edition chain"), next to the existing direct fit against the
// provider's tracks. The strict fitSubtitleTimings gate decides every fit;
// this module only chooses between accepted fits. Pure: no I/O, no DOM.

import { fitSubtitleTimings, type SubtitleTimingFit } from "./subtitleReferenceSync";

export type TimingVia = "direct" | "edition_chain";
export interface EditionFit { fit: SubtitleTimingFit; via: TimingVia }
export interface EditionAnchor {
  /** Language of the provider reference and of the anchor file (base code). */
  lang: string;
  /** The anchor file's cue starts mapped onto the video timeline. */
  alignedStarts: number[];
  fit: SubtitleTimingFit;
  /** Which candidate became the anchor (caller-defined identity). */
  candidate: number;
}

/** "en-US" → "en", "pt_BR" → "pt", "" → "". Lower-case base language. */
export function baseLanguage(code: string | null | undefined): string {
  return String(code ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
}

/** Original language first, then the target's language, then the rest, each
 *  group in input order. Without a known original language the target's
 *  language leads, as before. */
export function orderReferences<T extends { lang: string }>(references: readonly T[], target: string, original: string | null | undefined): T[] {
  const rank = (lang: string) => {
    const base = baseLanguage(lang);
    if (original && base === baseLanguage(original)) return 0;
    if (base === baseLanguage(target)) return 1;
    return 2;
  };
  return references.map((reference, index) => ({ reference, index }))
    .sort((a, b) => rank(a.reference.lang) - rank(b.reference.lang) || a.index - b.index)
    .map(({ reference }) => reference);
}

function better(a: SubtitleTimingFit | null, b: SubtitleTimingFit | null): SubtitleTimingFit | null {
  if (!a) return b;
  if (!b) return a;
  return b.share > a.share ? b : a;
}

/** The candidate whose timing fits the reference best becomes the anchor. */
export function chooseAnchor(
  referenceStarts: readonly number[],
  candidates: readonly { id: number; starts: readonly number[] }[],
  lang: string,
): EditionAnchor | null {
  let best: { id: number; starts: readonly number[]; fit: SubtitleTimingFit } | null = null;
  for (const candidate of candidates) {
    const fit = fitSubtitleTimings(candidate.starts, referenceStarts);
    if (fit && (!best || fit.share > best.fit.share)) best = { ...candidate, fit };
  }
  if (!best) return null;
  const { scale, shiftSec } = best.fit;
  return {
    lang: baseLanguage(lang),
    candidate: best.id,
    fit: best.fit,
    alignedStarts: best.starts.map((start) => scale * start + shiftSec),
  };
}

/** Best accepted fit for one external file: direct against the provider's
 *  reference timelines, or through the aligned anchor file of the same
 *  edition. The anchor file itself keeps its own direct fit. */
export function bestEditionFit(
  starts: readonly number[],
  directReferences: readonly (readonly number[])[],
  anchor: EditionAnchor | null,
  candidateId?: number,
): EditionFit | null {
  if (anchor && candidateId === anchor.candidate) return { fit: anchor.fit, via: "direct" };
  let direct: SubtitleTimingFit | null = null;
  for (const reference of directReferences) direct = better(direct, fitSubtitleTimings(starts, reference));
  const chained = anchor ? fitSubtitleTimings(starts, anchor.alignedStarts) : null;
  if (chained && (!direct || chained.share > direct.share)) return { fit: chained, via: "edition_chain" };
  return direct ? { fit: direct, via: "direct" } : null;
}

/** Index of the candidate with the best accepted fit, or null when none fits.
 *  Ties keep the earlier (already preferred) candidate. */
export function bestCandidate(fits: readonly (EditionFit | null)[]): number | null {
  let best: number | null = null;
  fits.forEach((entry, index) => {
    if (!entry) return;
    if (best === null || entry.fit.share > fits[best]!.fit.share) best = index;
  });
  return best;
}

/** At most `max` references, chosen for diversity: the first original-language
 *  track and the first target-language track are both kept when they exist
 *  (two original-language variants, e.g. regular and SDH, must not push out a
 *  target-language track that fits the file directly), then the rest in
 *  orderReferences order. */
export function selectReferences<T extends { lang: string }>(references: readonly T[], target: string, original: string | null | undefined, max = 2): T[] {
  const ordered = orderReferences(references, target, original);
  const originalBase = baseLanguage(original);
  const targetBase = baseLanguage(target);
  const picked: T[] = [];
  const take = (reference: T | undefined) => { if (reference && !picked.includes(reference) && picked.length < max) picked.push(reference); };
  if (originalBase) take(ordered.find((reference) => baseLanguage(reference.lang) === originalBase));
  take(ordered.find((reference) => baseLanguage(reference.lang) === targetBase));
  for (const reference of ordered) take(reference);
  return picked;
}
