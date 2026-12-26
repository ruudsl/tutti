import api from './client';
import type { MusicList, MusicPiece, MusicTitle, Genre } from '../types';

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

// Music Lists
export const getMusicLists = async (orchestraId: string): Promise<MusicList[]> => {
  const { data } = await api.get(`/music-lists/orchestra/${orchestraId}`);
  return data;
};

export const getMyMusicLists = async (): Promise<MusicList[]> => {
  const { data } = await api.get('/music-lists/my-lists');
  return data;
};

export const getMusicList = async (id: string): Promise<MusicList & { pieces: MusicPiece[] }> => {
  const { data } = await api.get(`/music-lists/${id}`);
  return data;
};

export const createMusicList = async (
  name: string,
  orchestraId: string,
  options?: {
    listType?: 'regular' | 'concert';
    concertDate?: string | null;
    concertLocation?: string | null;
  },
): Promise<{ id: string }> => {
  const { data } = await api.post('/music-lists', { name, orchestraId, ...options });
  return data;
};

export const updateMusicList = async (
  id: string,
  listData: {
    name: string;
    listType?: 'regular' | 'concert';
    concertDate?: string | null;
    concertLocation?: string | null;
  },
): Promise<void> => {
  await api.put(`/music-lists/${id}`, listData);
};

export const downloadProgramPdf = async (listId: string): Promise<Blob> => {
  const { data } = await api.get(`/music-lists/${listId}/program-pdf`, { responseType: 'blob' });
  return data;
};

export const deleteMusicList = async (id: string): Promise<void> => {
  await api.delete(`/music-lists/${id}`);
};

export const addPieceToList = async (listId: string, pieceId: string): Promise<void> => {
  await api.post(`/music-lists/${listId}/pieces`, { pieceId });
};

export const removePieceFromList = async (listId: string, pieceId: string): Promise<void> => {
  await api.delete(`/music-lists/${listId}/pieces/${pieceId}`);
};

export const addTitleToList = async (listId: string, title: string): Promise<{ added: number; total: number }> => {
  const { data } = await api.post(`/music-lists/${listId}/titles`, { title });
  return data;
};

export const removeTitleFromList = async (listId: string, title: string): Promise<{ removed: number }> => {
  const { data } = await api.delete(`/music-lists/${listId}/titles`, { data: { title } });
  return data;
};

export const reorderMusicLists = async (orchestraId: string, listIds: string[]): Promise<void> => {
  await api.put('/music-lists/reorder', { orchestraId, listIds });
};

export const toggleMusicListActive = async (listId: string): Promise<{ isActive: boolean }> => {
  const { data } = await api.patch(`/music-lists/${listId}/toggle-active`);
  return data;
};

export const reorderTitlesInList = async (listId: string, titleOrder: string[]): Promise<{ message: string }> => {
  const { data } = await api.put(`/music-lists/${listId}/reorder-titles`, { titleOrder });
  return data;
};

// Music Pieces
export const getMusicPieces = async (filters?: {
  search?: string;
  instrumentId?: string;
  listId?: string;
}): Promise<MusicPiece[]> => {
  const { data } = await api.get('/music-pieces', { params: filters });
  return data;
};

export const getMusicPiecesPaginated = async (filters?: {
  search?: string;
  instrumentId?: string;
  listId?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedResponse<MusicPiece>> => {
  const { data } = await api.get('/music-pieces', { params: filters });
  return data;
};

export const getMyMusicPieces = async (): Promise<MusicPiece[]> => {
  const { data } = await api.get('/music-pieces/my-pieces');
  return data;
};

/** Wat een keuzelijst met titels nodig heeft; voor elke rol op te vragen. */
export type Titelkeuze = Pick<MusicTitle, 'id' | 'title' | 'arranger' | 'durationSeconds'>;

export const getTitelkeuze = async (search?: string): Promise<Titelkeuze[]> => {
  const { data } = await api.get('/music-pieces/titelkeuze', { params: search ? { search } : undefined });
  return data;
};

/** Het bibliotheekbeheer; alleen voor beheerder en muziekcommissie. */
export const getMusicTitles = async (filters?: {
  search?: string;
  listId?: string;
  genreId?: string;
}): Promise<MusicTitle[]> => {
  const { data } = await api.get('/music-pieces/titles', { params: filters });
  return data;
};

export const uploadMusicPieces = async (
  files: File[],
  listId?: string,
  youtubeUrls?: Record<string, string>,
): Promise<{ uploaded: unknown[]; errors?: { filename: string; error: string }[] }> => {
  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  if (listId) formData.append('listId', listId);
  if (youtubeUrls) formData.append('youtubeUrls', JSON.stringify(youtubeUrls));

  const { data } = await api.post('/music-pieces/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
};

export const uploadMusicPiecesZip = async (
  zipFile: File,
  listId?: string,
): Promise<{ uploaded: unknown[]; errors?: { filename: string; error: string }[]; skipped?: string[] }> => {
  const formData = new FormData();
  // Onder 'file', de naam die de route verwacht (zipUpload.single('file')).
  // Tot september 2026 stond hier 'zip': multer weigerde dat veld en elke
  // zip-upload vanuit het scherm eindigde in een 500.
  formData.append('file', zipFile);
  if (listId) formData.append('listId', listId);

  const { data } = await api.post('/music-pieces/upload-zip', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
};

export const refreshInstrumentLinks = async (): Promise<{
  updated: number;
  alreadyLinked: number;
  notFound: number;
  total: number;
}> => {
  const { data } = await api.post('/music-pieces/refresh-instruments');
  return data;
};

export const updateMusicPiece = async (
  id: string,
  pieceData: {
    title?: string;
    arranger?: string;
    instrumentId?: string;
    tuning?: string;
    groupNumber?: string;
    clef?: string;
    youtubeUrl?: string;
    isShared?: boolean;
  },
): Promise<void> => {
  await api.put(`/music-pieces/${id}`, pieceData);
};

export const deleteMusicPiece = async (id: string): Promise<void> => {
  await api.delete(`/music-pieces/${id}`);
};

export const deleteMusicPiecesBulk = async (ids: string[]): Promise<{ count: number }> => {
  const { data } = await api.post('/music-pieces/bulk-delete', { ids });
  return data;
};

export const restoreMusicPiece = async (id: string): Promise<void> => {
  await api.post(`/music-pieces/${id}/restore`);
};

/**
 * Haalt de bestandsnaam uit een Content-Disposition-kopregel.
 *
 * Express stuurt bij een naam met niet-ASCII tekens twee vormen mee: `filename`
 * met een vraagteken op de plek van elk bijzonder teken, en `filename*` met de
 * echte naam in UTF-8 (RFC 5987). Wie alleen naar `filename` keek, bood
 * "Ma?ana.pdf" aan - een naam die Windows niet eens accepteert. `filename*`
 * wint daarom, met `filename` als terugval.
 */
function leesBestandsnaam(contentDisposition: string | undefined, standaard = 'muziekstuk.pdf'): string {
  if (!contentDisposition) return standaard;

  const gecodeerd = contentDisposition.match(/filename\*=\s*[^']*'[^']*'([^;]+)/i);
  if (gecodeerd) {
    try {
      return decodeURIComponent(gecodeerd[1].trim());
    } catch {
      // Een half gecodeerde naam mag de download niet tegenhouden; val terug
      // op de gewone vorm hieronder.
    }
  }

  const gewoon = contentDisposition.match(/filename="([^"]+)"|filename=([^\s;]+)/i);
  if (gewoon) return gewoon[1] || gewoon[2];

  return standaard;
}

export const downloadMusicPiece = async (id: string): Promise<void> => {
  const response = await api.get(`/music-pieces/${id}/download`, {
    responseType: 'blob',
  });

  const filename = leesBestandsnaam(response.headers['content-disposition']);

  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

/**
 * De pdf van een stuk als blob, voor de ingebouwde bladmuziekweergave.
 *
 * `downloadMusicPiece` hiernaast start een download; deze geeft alleen de
 * inhoud terug, zodat de aanroeper er zelf een blob-adres van kan maken. Stond
 * als kale fetch in MyMusic.tsx.
 */
export const getMusicPieceBlob = async (id: string): Promise<Blob> => {
  const response = await api.get(`/music-pieces/${id}/download`, { responseType: 'blob' });
  return response.data;
};

/**
 * Alle stukken van een muzieklijst in één zip.
 *
 * Stond als kale fetch in MyMusic.tsx, met een eigen regex voor de
 * bestandsnaam die `filename*` niet kende. Hier loopt hij via dezelfde lezer
 * als de andere downloads.
 */
export const downloadMusicListZip = async (listId: string): Promise<void> => {
  const response = await api.get(`/music-lists/${listId}/download-zip`, { responseType: 'blob' });

  const filename = leesBestandsnaam(response.headers['content-disposition'], 'muziek.zip');
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

export const shareMusicPiece = async (id: string, associationId: string): Promise<void> => {
  await api.post(`/music-pieces/${id}/share`, { associationId });
};

export const getSharedMusicPieces = async (): Promise<MusicPiece[]> => {
  const { data } = await api.get('/music-pieces/shared');
  return data;
};

export const getYouTubeMeta = async (
  url: string,
): Promise<{
  title: string;
  author: string;
  thumbnailUrl: string;
  videoId: string;
}> => {
  const { data } = await api.get('/music-pieces/youtube-meta', { params: { url } });
  return data;
};

export const getTitleMeta = async (
  title: string,
  arranger?: string | null,
): Promise<{
  title: string;
  arranger: string | null;
  youtubeUrl: string | null;
  description: string | null;
  durationSeconds: number;
  isShared: boolean;
  genres: Genre[];
}> => {
  const params = arranger ? `?arranger=${encodeURIComponent(arranger)}` : '';
  const { data } = await api.get(`/music-pieces/title-meta/${encodeURIComponent(title)}${params}`);
  return data;
};

export const updateTitleMeta = async (titleData: {
  title: string;
  arranger?: string | null;
  youtubeUrl?: string | null;
  description?: string | null;
  durationSeconds?: number;
  grade?: string | null;
  isShared?: boolean;
  genreIds?: string[];
  internalNotes?: string | null;
}): Promise<{ id: string }> => {
  const { data } = await api.put('/music-pieces/title-meta', titleData);
  return data;
};

export const bulkUpdatePieces = async (
  pieceIds: string[],
  updates: {
    instrumentId?: string | null;
    addToListId?: string;
    removeFromListId?: string;
  },
): Promise<{ message: string; updated: number }> => {
  const { data } = await api.put('/music-pieces/bulk', { pieceIds, updates });
  return data;
};

export const bulkDeletePieces = async (pieceIds: string[]): Promise<{ message: string; deleted: number }> => {
  const { data } = await api.delete('/music-pieces/bulk', { data: { pieceIds } });
  return data;
};

// MP3 upload for titles
export const uploadTitleMp3 = async (
  titleId: string,
  file: File,
): Promise<{ message: string; mp3FilePath: string }> => {
  const formData = new FormData();
  formData.append('mp3', file);
  const { data } = await api.post(`/music-pieces/title-mp3/${titleId}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return data;
};

export const deleteTitleMp3 = async (titleId: string): Promise<void> => {
  await api.delete(`/music-pieces/title-mp3/${titleId}`);
};

// PDF Thumbnails
export const getPdfThumbnailUrl = (
  filename: string,
  options?: {
    page?: number;
    size?: 'small' | 'medium' | 'large';
  },
): string => {
  const baseUrl = api.defaults.baseURL || '/api';
  const params = new URLSearchParams();
  if (options?.page) params.set('page', String(options.page));
  if (options?.size) params.set('size', options.size);
  const queryString = params.toString();
  return `${baseUrl}/thumbnails/${encodeURIComponent(filename)}${queryString ? `?${queryString}` : ''}`;
};

export const getPdfInfo = async (filename: string): Promise<{ filename: string; pageCount: number }> => {
  const { data } = await api.get(`/thumbnails/${encodeURIComponent(filename)}/info`);
  return data;
};

/**
 * Adres voor <audio src>, dat geen Authorization-kopregel kan meesturen.
 *
 * Hier stond het sessietoken in `?token=`; een adres belandt in logboeken,
 * browsergeschiedenis en Referer-kopregels. Nu vraagt de frontend een
 * download-token aan voor dit ene bestand (POST /download-token/bron). Dat
 * geldt vijf minuten en alleen op het mp3-adres; zie components/Mp3Speler.
 */
export const getMp3Url = async (filename: string): Promise<string> => {
  const { data } = await api.post<{ token: string }>('/download-token/bron', { soort: 'mp3', id: filename });
  const baseUrl = api.defaults.baseURL || '';
  return `${baseUrl}/music-pieces/mp3/${encodeURIComponent(filename)}?token=${encodeURIComponent(data.token)}`;
};

// Fetch MP3 as a blob with proper Authorization header (avoids token in URL)
export const getMp3Blob = async (filename: string): Promise<Blob> => {
  const response = await api.get(`/music-pieces/mp3/${filename}`, {
    responseType: 'blob',
  });
  return response.data;
};

/**
 * Create a blob URL for audio playback - RECOMMENDED over getMp3Url.
 * This approach keeps the JWT token in the Authorization header instead of the URL.
 * Remember to call revokeBlobUrl() when the audio element is unmounted to free memory.
 */
export const createMp3BlobUrl = async (filename: string): Promise<string> => {
  const blob = await getMp3Blob(filename);
  return URL.createObjectURL(blob);
};

// Revoke a blob URL when no longer needed to free memory
export const revokeBlobUrl = (url: string): void => {
  if (url.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
};

/**
 * Een pdf die vanuit een ander programma is gedeeld (de share target van de
 * geïnstalleerde app).
 *
 * Stond als kale fetch in ShareTarget.tsx. Juist hier is de afhandeling van
 * een 401 belangrijk: wie een bestand deelt vanuit een andere app komt op deze
 * pagina binnen zonder eerst iets van de applicatie gezien te hebben, en een
 * verlopen sessie gaf dan alleen "Fout bij verwerken".
 */
/**
 * Deze drie stonden alleen in src/api.ts en hadden nog geen module-thuis.
 * Verhuisd bij het opheffen van dat bestand.
 *
 * De twee batch-exports lazen de bestandsnaam met een eigen regex die
 * `filename*` niet kende - dezelfde fout die downloadMusicPiece had. Ze
 * gebruiken nu leesBestandsnaam hierboven, met hun eigen terugvalnaam.
 */
// Upload with progress tracking
export const uploadMusicPiecesWithProgress = async (
  files: File[],
  options: {
    listId?: string;
    youtubeUrls?: Record<string, string>;
    onProgress?: (progress: number) => void;
    onUploadStart?: () => void;
    onUploadComplete?: () => void;
  } = {},
): Promise<{ uploaded: unknown[]; errors?: { filename: string; error: string }[] }> => {
  const { listId, youtubeUrls, onProgress, onUploadStart, onUploadComplete } = options;

  const formData = new FormData();
  files.forEach((file) => formData.append('files', file));
  if (listId) formData.append('listId', listId);
  if (youtubeUrls) formData.append('youtubeUrls', JSON.stringify(youtubeUrls));

  onUploadStart?.();

  const { data } = await api.post('/music-pieces/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (progressEvent) => {
      if (progressEvent.total) {
        const percentCompleted = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onProgress?.(percentCompleted);
      }
    },
  });

  onUploadComplete?.();

  return data;
};

// Batch export music pieces as ZIP
export const batchExportMusicPieces = async (pieceIds: string[], includeMetadata = true): Promise<void> => {
  const response = await api.post(
    '/music-pieces/batch-export',
    {
      pieceIds,
      includeMetadata,
    },
    {
      responseType: 'blob',
    },
  );

  const filename = leesBestandsnaam(
    response.headers['content-disposition'],
    `muziekstukken-export-${new Date().toISOString().slice(0, 10)}.zip`,
  );

  // Create download link
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

// Batch export all pieces for a specific title as ZIP
export const batchExportByTitle = async (title: string, arranger?: string): Promise<void> => {
  const response = await api.post(
    '/music-pieces/batch-export-by-title',
    {
      title,
      arranger,
    },
    {
      responseType: 'blob',
    },
  );

  const safeTitle = title.replace(/[^a-zA-Z0-9]/g, '_').substring(0, 50);
  const filename = leesBestandsnaam(
    response.headers['content-disposition'],
    `${safeTitle}-${new Date().toISOString().slice(0, 10)}.zip`,
  );

  // Create download link
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

/** De MusicXML van een titel. Een gewone link kan niet: die stuurt het token niet mee. */
export const downloadMusicXml = async (titleId: string): Promise<void> => {
  const response = await api.get(`/music-pieces/title-musicxml/${titleId}`, { responseType: 'blob' });
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', leesBestandsnaam(response.headers['content-disposition'], 'titel.musicxml'));
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};
