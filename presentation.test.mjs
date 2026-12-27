import test from 'node:test';
import assert from 'node:assert/strict';
import engine from './dist/index.js';

test('migrate presets and resolve overlay, fallback and native styles', () => {
  const saved = { version: 1, size: 'large', color: 'yellow' };
  const value = engine.normalizeSubtitleAppearance(saved);
  assert.deepEqual(value, { ...engine.DEFAULT_SUBTITLE_APPEARANCE, ...saved, scale: 1.5 });
  assert.deepEqual(engine.subtitleStyles(value), {
    color: '#ffd54f', backgroundColor: 'rgba(0, 0, 0, 0.66)',
    fontFamily: 'Arial, Helvetica, sans-serif', textShadow: engine.SUBTITLE_EDGES.shadow,
    cueFontSize: '1.58em', overlayFontSize: 'clamp(24px, 3.9vw, 45px)', fallbackFontSize: '24px',
  });
  for (const scale of [NaN, Infinity, 0.49, 4.01, '2']) {
    assert.equal(engine.normalizeSubtitleAppearance({ ...saved, scale }), null);
  }
  for (const field of ['color','size','edge','fontFamily','background']) {
    assert.equal(engine.normalizeSubtitleAppearance({ ...saved, [field]: 'constructor' }), null);
  }
  assert.equal(engine.normalizeSubtitleScale(1.37), 1.4);
  assert.equal(engine.nearestSubtitleSize(1.4), 'large');
  assert.equal(engine.subtitlePresetSizeForScale(1.4), null);
  assert.equal(engine.subtitlePresetSizeForScale(2), 'extra-large');
});

const region = { id: 'box', width: 60, height: 20, widthUnits: 1, heightUnits: 1,
  viewportAnchorUnits: 1, viewportAnchorX: 50, viewportAnchorY: 90,
  regionAnchorX: 50, regionAnchorY: 100 };
function cue(overrides = {}) {
  return { region, nestedCues: [], position: null, line: null, size: 0,
    writingMode: 'horizontal-tb', textAlign: 'start', direction: 'rtl', displayAlign: 'after',
    lineInterpretation: 0, lineAlign: 'start', positionAlign: 'auto',
    clone() { return { ...this }; }, ...overrides };
}
const layout = (input, lineAlign = true) => engine.preserveSubtitleRegions([input], { lineAlign })[0];

test('inherit regions without mutating or merging duplicate cues', () => {
  const child = cue({ region: { ...region, id: '' } });
  const input = cue({ nestedCues: [child, child], line: 12 });
  const result = layout(input);
  assert.equal(result.line, 12);
  assert.equal(result.nestedCues.length, 2);
  assert.notEqual(...result.nestedCues);
  for (const c of result.nestedCues) {
    assert.deepEqual([c.position, c.size, c.positionAlign, c.textAlign, c.line, c.lineAlign],
      [80, 60, 'line-right', 'right', 90, 'end']);
  }
  assert.equal(child.position, null);
});

test('respect explicit positions and unsupported units; use auto lines on limited engines', () => {
  for (const options of [{ position: 0 }, { size: 12 }, { writingMode: 'vertical-rl' },
    { region: { ...region, heightUnits: 0 } }, { region: { ...region, width: NaN } }]) {
    const input = cue(options);
    assert.deepEqual(layout(input), input);
  }
  assert.equal(layout(cue(), false).line, null);
  assert.equal(layout(cue({ displayAlign: 'before' }), false).line, 70);
  assert.equal(layout(cue({ displayAlign: 'center' })).line, 80);
  const clipped = layout(cue({ region: { ...region, viewportAnchorX: 110 }, textAlign: 'center' }));
  assert.deepEqual([clipped.size, clipped.position], [20, 90]);
});

test('overlay margins, controls and asymmetric safe insets use viewport pixels', () => {
  const box = engine.subtitleSafeArea;
  assert.deepEqual(box(1000, 500), { left: 60, top: 0, width: 880, height: 465, bottom: 35 });
  assert.deepEqual(box(1000, 500, { raised: true, insets: { left: 80, top: 20, bottom: 50 } }),
    { left: 80, top: 20, width: 860, height: 366, bottom: 114 });
  assert.deepEqual(box(20, 10, { raised: true, insets: { right: 50 } }), null);
  assert.equal(box(NaN, 500), null);
  assert.equal(box(100, 100, { insets: { left: -2 } }), null);
  assert.equal(box(100, 100, { raised: true, controlsHeight: 30 }).bottom, 37);
});
