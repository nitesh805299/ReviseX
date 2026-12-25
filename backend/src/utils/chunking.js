export const DEFAULT_CHUNK_SIZE = 450_000;
export const CHUNK_THRESHOLD = 450_000;
export const MIN_CHUNK_SIZE = 100;
export const MAX_CHUNK_SIZE = 1_500_000;

export function normalizeChunkSize(rawSize) {
  const num = Number(rawSize);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_CHUNK_SIZE;
  return Math.max(MIN_CHUNK_SIZE, Math.min(MAX_CHUNK_SIZE, Math.floor(num)));
}

/**
 * Splits a string into UTF-16-safe chunks without breaking surrogate pairs.
 */
export function buildChunkMeta(text, rawChunkSize = DEFAULT_CHUNK_SIZE) {
  const str = typeof text === 'string' ? text : '';
  const chunkSize = normalizeChunkSize(rawChunkSize);
  const totalLength = str.length;
  const totalChunks = totalLength === 0 ? 1 : Math.ceil(totalLength / chunkSize);
  return { totalLength, totalChunks, chunkSize };
}

export function getChunkSlice(text, index, rawChunkSize = DEFAULT_CHUNK_SIZE) {
  const str = typeof text === 'string' ? text : '';
  const chunkSize = normalizeChunkSize(rawChunkSize);
  const meta = buildChunkMeta(str, chunkSize);
  const idx = Number(index);

  if (!Number.isInteger(idx) || idx < 0 || idx >= meta.totalChunks) {
    const err = new Error(`Invalid chunk index ${index} (expected 0..${meta.totalChunks - 1})`);
    err.statusCode = 400;
    throw err;
  }

  let start = idx * chunkSize;
  let end = Math.min(str.length, (idx + 1) * chunkSize);

  // Avoid splitting a UTF-16 surrogate pair across chunk boundaries
  if (start > 0 && start < str.length) {
    const code = str.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) start += 1;
  }
  if (end < str.length) {
    const code = str.charCodeAt(end);
    if (code >= 0xdc00 && code <= 0xdfff) end += 1;
  }

  const chunk = str.slice(start, end);
  return {
    index: idx,
    totalChunks: meta.totalChunks,
    chunkSize,
    totalLength: meta.totalLength,
    chunk,
    done: idx === meta.totalChunks - 1,
  };
}
