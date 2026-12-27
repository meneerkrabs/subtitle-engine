# subtitle-engine

Align subtitle editions using cue timestamps, offset correlation and linear drift fitting.

```sh
npm ci
npm test
node -e 'console.log(require("./dist").baseLanguage("en-US"))'
```

Import `fitSubtitleTimings(candidate, reference)` from the compiled index. Inputs are sorted cue starts in seconds. A null fit means insufficient evidence. `retimeSubtitleVtt` applies an accepted fit to WebVTT. The optional URL reader is for trusted URLs only.

## License

MIT. See LICENSE.
