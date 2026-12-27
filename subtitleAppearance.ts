export const SUBTITLE_SCALE_MIN = 0.5;
export const SUBTITLE_SCALE_MAX = 4;
export const SUBTITLE_SCALE_STEP = 0.1;

export const SUBTITLE_SIZE_MULTIPLIERS = Object.freeze({
  small: 0.8,
  normal: 1,
  large: 1.5,
  "extra-large": 2,
} as const);

export const SUBTITLE_COLORS = Object.freeze({
  white: "#ffffff",
  yellow: "#ffd54f",
  cyan: "#7fdbff",
  green: "#8ff0a4",
} as const);

export const SUBTITLE_BACKGROUNDS = Object.freeze({
  none: "transparent",
  subtle: "rgba(0, 0, 0, 0.66)",
  solid: "#000000",
} as const);

export const SUBTITLE_EDGES = Object.freeze({
  none: "none",
  shadow: "0 0.08em 0.16em rgba(0, 0, 0, 0.95), 0 0 0.28em rgba(0, 0, 0, 0.85)",
  outline: "-0.06em -0.06em 0 #000, 0.06em -0.06em 0 #000, -0.06em 0.06em 0 #000, 0.06em 0.06em 0 #000",
} as const);

export const SUBTITLE_FONT_FAMILIES = Object.freeze({
  sans: "Arial, Helvetica, sans-serif",
  serif: "Georgia, 'Times New Roman', serif",
  mono: "'SFMono-Regular', Consolas, 'Liberation Mono', monospace",
} as const);

export type SubtitleSize = keyof typeof SUBTITLE_SIZE_MULTIPLIERS;
export type SubtitleColor = keyof typeof SUBTITLE_COLORS;
export type SubtitleBackground = keyof typeof SUBTITLE_BACKGROUNDS;
export type SubtitleEdge = keyof typeof SUBTITLE_EDGES;
export type SubtitleFontFamily = keyof typeof SUBTITLE_FONT_FAMILIES;
export type SubtitleAppearance = Readonly<{
  version: 1;
  size: SubtitleSize;
  scale: number;
  color: SubtitleColor;
  background: SubtitleBackground;
  edge: SubtitleEdge;
  fontFamily: SubtitleFontFamily;
}>;
export const DEFAULT_SUBTITLE_APPEARANCE: SubtitleAppearance = Object.freeze({
  version: 1,
  size: "normal",
  scale: SUBTITLE_SIZE_MULTIPLIERS.normal,
  color: "white",
  background: "subtle",
  edge: "shadow",
  fontFamily: "sans",
});

export const SUBTITLE_SIZE_PRESETS = Object.freeze([
  { value: "small", label: "0.8x" },
  { value: "normal", label: "1x" },
  { value: "large", label: "1.5x" },
  { value: "extra-large", label: "2x" },
] as const satisfies ReadonlyArray<{ value: SubtitleSize; label: string }>);

export const SUBTITLE_COLOR_PRESETS = Object.freeze([
  { value: "white", hex: SUBTITLE_COLORS.white },
  { value: "yellow", hex: SUBTITLE_COLORS.yellow },
  { value: "cyan", hex: SUBTITLE_COLORS.cyan },
  { value: "green", hex: SUBTITLE_COLORS.green },
] as const satisfies ReadonlyArray<{ value: SubtitleColor; hex: string }>);

function formatScaledNumber(base: number, multiplier: number): string {
  return Number((base * multiplier).toFixed(2)).toString();
}

function scaleClamp(minPx: number, viewportVw: number, maxPx: number, multiplier: number): string {
  const min = formatScaledNumber(minPx, multiplier);
  const vw = formatScaledNumber(viewportVw, multiplier);
  const max = formatScaledNumber(maxPx, multiplier);
  return `clamp(${min}px, ${vw}vw, ${max}px)`;
}

export function subtitleCueFontSize(scale: number): string {
  return `${formatScaledNumber(1.05, scale)}em`;
}

export function subtitlePlayerOverlayFontSize(scale: number): string {
  return scaleClamp(16, 2.6, 30, scale);
}

export function subtitlePlayerOverlayFallbackFontSize(scale: number): string {
  return `${formatScaledNumber(16, scale)}px`;
}

export function subtitlePresetSizeForScale(scale: number): SubtitleSize | null {
  for (const preset of SUBTITLE_SIZE_PRESETS) {
    if (Math.abs(SUBTITLE_SIZE_MULTIPLIERS[preset.value] - scale) < 0.001) return preset.value;
  }
  return null;
}

export function nearestSubtitleSize(scale: number): SubtitleSize {
  return SUBTITLE_SIZE_PRESETS.reduce((nearest, preset) => (
    Math.abs(SUBTITLE_SIZE_MULTIPLIERS[preset.value] - scale)
      < Math.abs(SUBTITLE_SIZE_MULTIPLIERS[nearest.value] - scale)
      ? preset
      : nearest
  )).value;
}

export function normalizeSubtitleScale(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < SUBTITLE_SCALE_MIN || value > SUBTITLE_SCALE_MAX) return null;
  return Number(value.toFixed(1));
}

function isSubtitleSize(value: unknown): value is SubtitleSize {
  return typeof value === "string" && Object.hasOwn(SUBTITLE_SIZE_MULTIPLIERS, value);
}

function isSubtitleColor(value: unknown): value is SubtitleColor {
  return typeof value === "string" && Object.hasOwn(SUBTITLE_COLORS, value);
}

function isSubtitleBackground(value: unknown): value is SubtitleBackground {
  return typeof value === "string" && Object.hasOwn(SUBTITLE_BACKGROUNDS, value);
}

function isSubtitleEdge(value: unknown): value is SubtitleEdge {
  return typeof value === "string" && Object.hasOwn(SUBTITLE_EDGES, value);
}

function isSubtitleFontFamily(value: unknown): value is SubtitleFontFamily {
  return typeof value === "string" && Object.hasOwn(SUBTITLE_FONT_FAMILIES, value);
}

export function normalizeSubtitleAppearance(value: unknown): SubtitleAppearance | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<SubtitleAppearance>;
  if (candidate.version !== 1) return null;
  if (!isSubtitleSize(candidate.size) || !isSubtitleColor(candidate.color)) return null;
  const scale = candidate.scale === undefined
    ? SUBTITLE_SIZE_MULTIPLIERS[candidate.size]
    : normalizeSubtitleScale(candidate.scale);
  if (scale === null) return null;
  const background = candidate.background === undefined ? "subtle" : candidate.background;
  const edge = candidate.edge === undefined ? "shadow" : candidate.edge;
  const fontFamily = candidate.fontFamily === undefined ? "sans" : candidate.fontFamily;
  if (!isSubtitleBackground(background) || !isSubtitleEdge(edge) || !isSubtitleFontFamily(fontFamily)) return null;
  return { version: 1, size: candidate.size, scale, color: candidate.color, background, edge, fontFamily };
}

export function subtitleStyles(value: SubtitleAppearance) {
  return {
    color: SUBTITLE_COLORS[value.color],
    backgroundColor: SUBTITLE_BACKGROUNDS[value.background],
    fontFamily: SUBTITLE_FONT_FAMILIES[value.fontFamily],
    textShadow: SUBTITLE_EDGES[value.edge],
    cueFontSize: subtitleCueFontSize(value.scale),
    overlayFontSize: subtitlePlayerOverlayFontSize(value.scale),
    fallbackFontSize: subtitlePlayerOverlayFallbackFontSize(value.scale),
  };
}
