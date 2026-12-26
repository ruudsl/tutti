import api from '../api/client';

export const CACHE_NAME = 'pdf-offline-cache';

/** Kopregel met de naam van het stuk; het adres zelf bevat alleen een id. */
export const TITELKOP = 'X-Titel';
const API_BASE = import.meta.env.VITE_API_URL || '/api';

export async function cachePdf(pieceId: string, titel?: string): Promise<boolean> {
  if (!localStorage.getItem('token')) return false;

  const cache = await caches.open(CACHE_NAME);
  const url = `${API_BASE}/music-pieces/${pieceId}/download`;

  try {
    // Zonder tijdslimiet: een ingescande partituur duurt op een trage
    // verbinding langer dan de vijftien seconden van de api-laag.
    const { data } = await api.get<Blob>(`/music-pieces/${pieceId}/download`, { responseType: 'blob', timeout: 0 });
    await cache.put(
      url,
      new Response(data, {
        headers: {
          'Content-Type': data.type || 'application/pdf',
          ...(titel && { [TITELKOP]: encodeURIComponent(titel) }),
        },
      }),
    );
    return true;
  } catch {
    return false;
  }
}

export async function getCachedPdf(pieceId: string): Promise<Response | undefined> {
  const cache = await caches.open(CACHE_NAME);
  const url = `${API_BASE}/music-pieces/${pieceId}/download`;
  return cache.match(url);
}

export async function isPdfCached(pieceId: string): Promise<boolean> {
  const cached = await getCachedPdf(pieceId);
  return !!cached;
}

export async function cacheListPdfs(
  pieces: { id: string; title?: string; instrumentName?: string | null }[],
  onProgress?: (cached: number, total: number) => void,
): Promise<number> {
  let cached = 0;
  for (const piece of pieces) {
    const success = await cachePdf(piece.id, [piece.title, piece.instrumentName].filter(Boolean).join(' - '));
    if (success) cached++;
    onProgress?.(cached, pieces.length);
  }
  return cached;
}

export async function getCacheStats(): Promise<{ count: number; sizeBytes: number }> {
  const cache = await caches.open(CACHE_NAME);
  const keys = await cache.keys();
  let sizeBytes = 0;
  for (const req of keys) {
    const res = await cache.match(req);
    if (res) {
      const blob = await res.clone().blob();
      sizeBytes += blob.size;
    }
  }
  return { count: keys.length, sizeBytes };
}

export async function clearPdfCache(): Promise<void> {
  await caches.delete(CACHE_NAME);
}

export async function removeCachedPdf(pieceId: string): Promise<void> {
  const cache = await caches.open(CACHE_NAME);
  const url = `${API_BASE}/music-pieces/${pieceId}/download`;
  await cache.delete(url);
}
