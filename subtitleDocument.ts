/** Small, cancellable plaintext subtitle reads. Never put a signed URL or cue
 * text into logs. No cookies are sent; the existing URL supplies its authority. */
export const MAX_SUBTITLE_DOCUMENT_BYTES = 2_000_000;
export async function readSubtitleDocument(url: string, current: () => boolean, timeoutMs = 4000): Promise<string | null> {
  if (!current()) return null;
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<null>(resolve => { timer = setTimeout(() => { abort.abort(); resolve(null); }, timeoutMs); });
  const read = (async () => {
    try {
      const response = await fetch(url, { credentials: 'omit', signal: abort.signal });
      if (!response.ok || !current() || abort.signal.aborted || Number(response.headers.get('content-length') || 0) > MAX_SUBTITLE_DOCUMENT_BYTES) return null;
      const reader = response.body?.getReader();
      if (!reader) return null; // cannot enforce a byte limit before allocation
      const decoder = new TextDecoder();
      let bytes = 0, text = '';
      try {
        while (current() && !abort.signal.aborted) {
          const next = await reader.read();
          if (!current() || abort.signal.aborted) return null;
          if (next.done) return text + decoder.decode();
          bytes += next.value.byteLength;
          if (bytes > MAX_SUBTITLE_DOCUMENT_BYTES) return null;
          text += decoder.decode(next.value, { stream: true });
        }
        return null;
      } finally { void reader.cancel().catch(() => {}); }
    } catch { return null; }
  })();
  try { return await Promise.race([read, timeout]); }
  finally { clearTimeout(timer!); abort.abort(); }
}
