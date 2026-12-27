/** Map horizontal percentage regions to native cue geometry. Unit 1 means
 * percentage; unresolved pixel and cell regions are left untouched. */
export interface SubtitleRegion {
  id: string;
  width: number;
  height: number;
  widthUnits: number;
  heightUnits: number;
  viewportAnchorUnits: number;
  viewportAnchorX: number;
  viewportAnchorY: number;
  regionAnchorX: number;
  regionAnchorY: number;
}
export interface LayoutCue {
  region: SubtitleRegion;
  nestedCues: LayoutCue[];
  position: number | null;
  line: number | null;
  size: number;
  writingMode: string;
  displayAlign: string;
  textAlign: string;
  direction: string;
  positionAlign: string;
  lineAlign: string;
  lineInterpretation: number;
  clone(): LayoutCue;
}

/** Chromium (Chrome, webOS, Android WebView) has no VTTCue lineAlign or
 * positionAlign: assigning them only adds an ignored property. There `line` is
 * always the box's top edge, and `position` is anchored where the text is
 * aligned (the centre for centred text, an edge otherwise). */
export interface NativeCueSupport { lineAlign: boolean }

export function nativeCueSupport(): NativeCueSupport {
  return { lineAlign: typeof VTTCue !== "undefined" && "lineAlign" in VTTCue.prototype };
}

/** Anchor the box the way an engine without positionAlign reads `position`;
 * engines that have positionAlign place the same box. start/end become the
 * physical side: engines disagree on which edge `start` anchors for RTL text
 * (the spec says line-left; Chrome 155 anchors right but aligns the text left). */
function horizontalAnchor(cue: LayoutCue, left: number, size: number): [number, string, string] {
  const rtl = cue.direction === "rtl";
  const align = cue.textAlign === "start" ? (rtl ? "right" : "left")
    : cue.textAlign === "end" ? (rtl ? "left" : "right") : cue.textAlign;
  if (align === "left") return [left, "line-left", align];
  if (align === "right") return [left + size, "line-right", align];
  return [left + size / 2, "center", cue.textAlign];
}

export function preserveSubtitleRegions(
  cues: LayoutCue[], support: NativeCueSupport = nativeCueSupport(), inherited?: SubtitleRegion,
): LayoutCue[] {
  return cues.map((cue) => {
    const region = cue.region?.id ? cue.region : inherited;
    const copy = cue.clone();
    copy.nestedCues = preserveSubtitleRegions(cue.nestedCues, support, region);
    // Explicit cue geometry (WebVTT, for example) wins over region fallback.
    if (!region || cue.position !== null || cue.line !== null || cue.size !== 0
      || cue.writingMode !== "horizontal-tb"
      || region.widthUnits !== 1 || region.heightUnits !== 1 || region.viewportAnchorUnits !== 1) return copy;
    const { width, height, viewportAnchorX: x, viewportAnchorY: y, regionAnchorX: ax, regionAnchorY: ay } = region;
    if (![width, height, x, y, ax, ay].every(Number.isFinite) || width <= 0 || height <= 0) return copy;
    const left = Math.max(0, Math.min(100, x - ax * width / 100));
    const top = Math.max(0, Math.min(100, y - ay * height / 100));
    if (left >= 100) return copy;
    copy.size = Math.min(width, 100 - left);
    [copy.position, copy.positionAlign, copy.textAlign] = horizontalAnchor(cue, left, copy.size);
    const bottom = Math.min(100, top + height);
    if (support.lineAlign) {
      copy.lineInterpretation = 1; // Shaka Cue.lineInterpretation.PERCENTAGE
      copy.line = cue.displayAlign === "before" ? top
        : cue.displayAlign === "center" ? (top + bottom) / 2 : bottom;
      copy.lineAlign = cue.displayAlign === "before" ? "start"
        : cue.displayAlign === "center" ? "center" : "end";
    } else if (cue.displayAlign === "before" || bottom <= 50) {
      // Without lineAlign only a top edge can be placed exactly.
      copy.lineInterpretation = 1;
      copy.line = top;
      copy.lineAlign = "start";
    } else {
      // A box ending at `line` would hang below it, past the screen edge: keep
      // the engine's own bottom line instead (Shaka leaves line "auto").
      copy.lineInterpretation = 0; // Shaka Cue.lineInterpretation.LINE_NUMBER
      copy.line = null;
    }
    return copy;
  });
}

export interface SubtitleAreaOptions {
  insets?: Partial<Record<"left" | "top" | "right" | "bottom", number>>;
  raised?: boolean;
  controlsHeight?: number;
}

/** Available overlay rectangle in pixels. Bottom is the offset from the lower edge. */
export function subtitleSafeArea(width: number, height: number, options: SubtitleAreaOptions = {}) {
  const { left = 0, right = 0, top = 0, bottom = 0 } = options.insets ?? {};
  const lift = options.raised ? options.controlsHeight ?? 64 : 0;
  if (![width, height, left, right, top, bottom, lift].every(n => Number.isFinite(n) && n >= 0)) {
    return null;
  }
  const margin = width * 6 / 100;
  const x = Math.max(left, margin);
  const offset = Math.max(bottom, height * 7 / 100) + lift;
  const w = width - x - Math.max(right, margin);
  const h = height - top - offset;
  return w > 0 && h > 0 ? { left: x, top, width: w, height: h, bottom: offset } : null;
}
