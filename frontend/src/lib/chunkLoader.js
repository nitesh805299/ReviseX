import { api } from './api';

/**
 * Fetches a page snapshot in sequential packets/chunks so large pages never exceed
 * Vercel's 4.5 MB serverless response limit. Retries each packet up to 2 times.
 */
export async function fetchChunkedSnapshot({
  endpoint,
  snapshotMeta,
  headers = undefined,
  onProgress = undefined,
}) {
  const totalChunks = snapshotMeta?.totalChunks || 1;
  const chunkSize = snapshotMeta?.chunkSize;
  const totalLength = snapshotMeta?.totalLength || 0;
  const parts = [];
  let loadedLength = 0;

  onProgress?.({ loaded: 0, total: totalChunks, loadedBytes: 0, totalBytes: totalLength });

  for (let index = 0; index < totalChunks; index += 1) {
    let lastErr = null;
    let packet = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const params = { index };
        if (chunkSize) params.size = chunkSize;
        const res = await api.get(endpoint, { params, headers });
        packet = res.data;
        break;
      } catch (err) {
        lastErr = err;
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1)));
        }
      }
    }

    if (!packet) {
      throw lastErr || new Error(`Failed to load packet ${index + 1} of ${totalChunks}.`);
    }

    const chunkText = typeof packet.chunk === 'string' ? packet.chunk : '';
    parts.push(chunkText);
    loadedLength += chunkText.length;

    onProgress?.({
      loaded: index + 1,
      total: packet.totalChunks || totalChunks,
      loadedBytes: loadedLength,
      totalBytes: packet.totalLength || totalLength,
    });
  }

  return parts.join('');
}

/**
 * Resolves snapshotHtml from an API response — inline when small, or assembled
 * packet-by-packet when snapshotChunked is true.
 */
export async function resolveSnapshotFromResponse({
  data,
  projectId,
  onProgress = undefined,
}) {
  if (!data) return '';
  if (!data.snapshotChunked && typeof data.snapshotHtml === 'string') {
    return data.snapshotHtml;
  }
  const meta = data.snapshotMeta;
  const pageId = meta?.pageId || data.page?._id;
  if (!projectId || !pageId || !meta) {
    return data.snapshotHtml || '';
  }
  return fetchChunkedSnapshot({
    endpoint: `/projects/${projectId}/pages/${pageId}/chunk`,
    snapshotMeta: meta,
    onProgress,
  });
}
