// Bound decoded bytes even for compressed or chunked provider responses.
export async function boundedJSON(r: Response): Promise<unknown> {
  const limit = 256 * 1024;
  if (!r.ok || !r.body || Number(r.headers.get("content-length")) > limit) {
    await r.body?.cancel();
    throw Error("Invalid provider response.");
  }
  const reader = r.body.getReader();
  let size = 0;
  const parts: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw Error("Provider response too large.");
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(
    new TextDecoder("utf8", { fatal: true }).decode(Buffer.concat(parts, size)),
  );
}
