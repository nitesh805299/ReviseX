export const DEFAULT_CHUNK_SIZE = 450_000;
export const CHUNK_THRESHOLD = 450_000;

export function normalizeChunkSize(rawSize) {
  const num = Number(rawSize);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_CHUNK_SIZE;
  return Math.max(100, Math.min(1_500_000, Math.floor(num)));
}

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

  if (start > 0 && start < str.length) {
    const code = str.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) start += 1;
  }
  if (end < str.length) {
    const code = str.charCodeAt(end);
    if (code >= 0xdc00 && code <= 0xdfff) end += 1;
  }

  return {
    index: idx,
    totalChunks: meta.totalChunks,
    chunkSize,
    totalLength: meta.totalLength,
    chunk: str.slice(start, end),
    done: idx === meta.totalChunks - 1,
  };
}
