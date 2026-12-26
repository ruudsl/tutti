/**
 * Waar geüploade bestanden staan.
 *
 * Alles ligt onder UPLOAD_DIR, want dat is de map die bij hosting op vaste
 * opslag staat. Opnames, wiki- en mailbijlagen gingen altijd naar `uploads/` in
 * de werkmap, en MP3's zonder eigen instelling naar de map van het programma.
 * Bij Docker en Render verdwenen die daardoor bij elke uitrol.
 */

import path from 'path';

/** De map van de backend zelf: src/utils en dist/utils liggen er even diep onder. */
const PROGRAMMA = path.resolve(__dirname, '../..');

export function uploadMap(): string {
  return process.env.UPLOAD_DIR || path.join(PROGRAMMA, 'uploads');
}

export function mp3Map(): string {
  return process.env.MP3_UPLOAD_DIR || path.join(uploadMap(), 'mp3');
}

export function musicxmlMap(): string {
  return process.env.MUSICXML_UPLOAD_DIR || path.join(uploadMap(), 'musicxml');
}

export function opnameMap(): string {
  return path.join(uploadMap(), 'recordings');
}

export function wikiMap(): string {
  return path.join(uploadMap(), 'wiki');
}

export function mailbijlagenMap(): string {
  return path.join(uploadMap(), 'email-attachments');
}

/** De `uploads`-mappen waar eerdere versies buiten UPLOAD_DIR om schreven. */
export function eerdereUploadMappen(): string[] {
  return [...new Set([path.join(PROGRAMMA, 'uploads'), path.resolve(process.cwd(), 'uploads')])];
}
