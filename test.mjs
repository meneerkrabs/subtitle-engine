import test from 'node:test';
import assert from 'node:assert/strict';
import engine from './dist/index.js';
const timing = engine, edition = engine;
test('read a synthetic VTT and extract seconds',async()=>{
 const text = await engine.readSubtitleDocument('data:text/plain,WEBVTT%0A%0A00:00:02.000%20--%3E%2000:00:03.000%0AHi',()=>true);
 assert.deepEqual(engine.subtitleDocumentStarts(text),[2]);
});
const { fitSubtitleTimings } = timing;
const { baseLanguage, orderReferences, selectReferences, chooseAnchor, bestEditionFit, bestCandidate } = edition;

// Deterministic world: the true dialogue events of one episode, the provider's
// own English track (its own line segmentation), and an OpenSubtitles release
// whose English and Dutch files share THEIR segmentation with each other.
function world(seed = 11) {
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const events = [];
  for (let t = 30; t < 5400; t += 2 + random() * 8) events.push(t);
  const keep = (list, share) => list.filter(() => random() < share);
  const extras = (count) => Array.from({ length: count }, () => 30 + random() * 5370);
  const provider = keep(events, 0.5);                       // Synthetic CC segmentation
  const releaseEn = keep(events, 0.6);                      // OpenSubtitles release, English
  const releaseNl = [...keep(releaseEn, 0.5), ...extras(Math.round(events.length * 0.4))].sort((a, b) => a - b);
  return { events, provider, releaseEn, releaseNl, random };
}
// A release file is on its own clock: video = scale * file + shift.
const toFile = (videoTimes, scale, shift) => videoTimes.map((t) => (t - shift) / scale);
const close = (fit, scale, shift) => Math.abs(fit.scale - scale) < 1e-3 && Math.abs(fit.shiftSec - shift) < 0.25;

test("language codes compare on their base language", () => {
  assert.equal(baseLanguage("en-US"), "en");
  assert.equal(baseLanguage("pt_BR"), "pt");
  assert.equal(baseLanguage(" NL "), "nl");
  assert.equal(baseLanguage(null), "");
});

test("references: original language first, then the target language, then the rest", () => {
  const refs = [{ lang: "nl" }, { lang: "de" }, { lang: "en-GB" }, { lang: "fr" }];
  assert.deepEqual(orderReferences(refs, "nl", "en").map((r) => r.lang), ["en-GB", "nl", "de", "fr"]);
  assert.deepEqual(orderReferences(refs, "nl", null).map((r) => r.lang), ["nl", "de", "en-GB", "fr"], "unknown original keeps target first");
});

test("the matching edition becomes the anchor; a different cut does not", () => {
  const w = world();
  const pal = 25 / 23.976, shift = 4.2;
  const rightEdition = toFile(w.releaseEn, pal, shift);
  // A recut: everything after the middle moves by 40 s relative to this video.
  const recut = toFile(w.releaseEn.map((t) => t > 2700 ? t + 40 : t), pal, shift);
  const anchor = chooseAnchor(w.provider, [{ id: 7, starts: recut }, { id: 3, starts: rightEdition }], "en-US");
  assert.ok(anchor);
  assert.equal(anchor.candidate, 3);
  assert.equal(anchor.lang, "en");
  assert.ok(close(anchor.fit, pal, shift));
  assert.equal(anchor.alignedStarts.length, rightEdition.length);
  assert.ok(Math.abs(anchor.alignedStarts[0] - w.releaseEn[0]) < 0.25, "anchor starts are on the video timeline");
  assert.equal(chooseAnchor(w.provider, [{ id: 1, starts: [1, 2, 3] }], "en"), null);
});

test("today's direct fit misses a translation of the edition; the edition chain finds it", () => {
  const w = world();
  const pal = 25 / 23.976, shift = 4.2;
  const nl = toFile(w.releaseNl, pal, shift);
  // Baseline (current behaviour): Dutch file against the provider's English track only.
  assert.equal(fitSubtitleTimings(nl, w.provider), null, "segmentation differs too much for a direct fit");
  assert.equal(bestEditionFit(nl, [w.provider], null), null);
  const anchor = chooseAnchor(w.provider, [{ id: 0, starts: toFile(w.releaseEn, pal, shift) }], "en");
  const result = bestEditionFit(nl, [w.provider], anchor, 1);
  assert.ok(result);
  assert.equal(result.via, "edition_chain");
  assert.ok(close(result.fit, pal, shift), JSON.stringify(result.fit));
});

test("a translation on its own clock still lands on the video timeline through the chain", () => {
  const w = world();
  const anchor = chooseAnchor(w.provider, [{ id: 0, starts: toFile(w.releaseEn, 1, 4.2) }], "en");
  // Same segmentation family, but this upload was shifted by its uploader.
  const result = bestEditionFit(toFile(w.releaseNl, 1, -9), [w.provider], anchor, 1);
  assert.ok(result && result.via === "edition_chain");
  assert.ok(close(result.fit, 1, -9));
});

test("the anchor file keeps its own direct fit; a better direct fit still wins", () => {
  const w = world();
  const english = toFile(w.releaseEn, 1, 4.2);
  const anchor = chooseAnchor(w.provider, [{ id: 5, starts: english }], "en");
  assert.deepEqual(bestEditionFit(english, [w.provider], anchor, 5), { fit: anchor.fit, via: "direct" });
  // A file that matches the provider track itself exactly prefers the direct fit.
  const exact = toFile(w.provider, 1, 2);
  const result = bestEditionFit(exact, [w.provider], anchor, 9);
  assert.equal(result.via, "direct");
  assert.ok(close(result.fit, 1, 2));
});

test("unrelated files never get a fit, with or without an anchor", () => {
  const w = world();
  const anchor = chooseAnchor(w.provider, [{ id: 0, starts: toFile(w.releaseEn, 1, 4.2) }], "en");
  const noise = Array.from({ length: 600 }, () => 30 + w.random() * 5370).sort((a, b) => a - b);
  assert.equal(bestEditionFit(noise, [w.provider], anchor, 2), null);
});

test("candidate ranking picks the best accepted fit and keeps the earlier one on ties", () => {
  const fit = (share) => ({ fit: { scale: 1, shiftSec: 0, matched: 40, share, confidence: 3 }, via: "direct" });
  assert.equal(bestCandidate([null, fit(0.5), fit(0.7), fit(0.7)]), 2);
  assert.equal(bestCandidate([fit(0.6), fit(0.6)]), 0);
  assert.equal(bestCandidate([null, null]), null);
});

test("reference selection keeps one original and one target track before filling up", () => {
  const refs = [{ lang: "en", id: 1 }, { lang: "en", id: 2 }, { lang: "nl", id: 3 }, { lang: "de", id: 4 }];
  assert.deepEqual(selectReferences(refs, "nl", "en").map((r) => r.id), [1, 3]);
  assert.deepEqual(selectReferences(refs, "fr", "en").map((r) => r.id), [1, 2], "no target track: fill in order");
  assert.deepEqual(selectReferences(refs, "nl", null).map((r) => r.id), [3, 1], "unknown original: target first");
  assert.deepEqual(selectReferences(refs, "en", "en", 3).map((r) => r.id), [1, 2, 3]);
});
