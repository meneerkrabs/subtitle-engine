# subtitle-engine

Align subtitle editions using cue timestamps, offset correlation and linear drift fitting.

```sh
npm ci
npm test
node -e 'console.log(require("./dist").baseLanguage("en-US"))'
```

Import `fitSubtitleTimings(candidate, reference)` from the compiled index. Inputs are sorted cue starts in seconds. A null fit means insufficient evidence. `retimeSubtitleVtt` applies an accepted fit to WebVTT. The optional URL reader is for trusted URLs only.

## Presentation adapters

```js
const s = require('./dist');
const appearance = s.normalizeSubtitleAppearance({ version: 1, size: 'large', color: 'cyan' })
  ?? s.DEFAULT_SUBTITLE_APPEARANCE;
const { cueFontSize, overlayFontSize, fallbackFontSize, ...style } = s.subtitleStyles(appearance);
const area = s.subtitleSafeArea(1280, 720, { raised: true, insets: { bottom: 24 } });
```

- Keep storage, events and UI state in the host. Load version 1 settings with `normalizeSubtitleAppearance` (invalid → null). For slider changes use `normalizeSubtitleScale` (0.5–4 in tenths, invalid → null), then `nearestSubtitleSize`. A preset selection sets `scale` from `SUBTITLE_SIZE_MULTIPLIERS`.
- Apply `style` to text. Use `cueFontSize` for `::cue`, or `fallbackFontSize` followed by `overlayFontSize` when CSS clamp is supported. The exported palette, font, edge and background maps also work independently.
- On resize, pass viewport dimensions and device insets in pixels. Anchor the overlay at `left` and `bottom` with `width` and **max** height `height`. Side and bottom margins are at least 6% and 7% respectively. Visible controls add `controlsHeight` (default 64) above the bottom margin. Null means invalid or no space. This computes bounds, not text wrapping or hardware rendering.
- In a cue displayer's append hook call `preserveSubtitleRegions(cues, { lineAlign: true })` before native conversion. Pass actual line alignment support or omit the argument for feature detection. Supply cloneable `LayoutCue` objects (percentage unit 1); nested cues inherit named regions. Explicit positions, unsupported units and vertical writing pass through. Keep player lifecycle and track selection in the host.

## License

MIT. See LICENSE.
