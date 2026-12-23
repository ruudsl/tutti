import type { NextFunction, Request, Response } from 'express';
import { MulterError } from 'multer';
import { ApiError } from './errorHandler';

/** Wat multer zegt over een formulier dat niet klopt of halverwege ophoudt. */
const KAPOT_FORMULIER = ['Multipart: Boundary not found', 'Unexpected end of form'];

/**
 * Alleen op `status` afgaan kan niet: een fout van een externe dienst heeft die
 * vaak ook, en een 401 van Mollie is geen 401 voor onze gebruiker. Daarom telt
 * alleen wat herkenbaar uit het inlezen van het verzoek komt.
 */
function vertaal(err: Error): ApiError | undefined {
  if (err instanceof MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? new ApiError(413, 'Het bestand is te groot.')
      : new ApiError(400, 'Ongeldige upload.');
  }
  if (KAPOT_FORMULIER.includes(err.message)) return new ApiError(400, 'Ongeldige upload.');

  const { status, type, expose, code } = err as { status?: number; type?: string; expose?: boolean; code?: string };
  if (err instanceof URIError && status === 400) return new ApiError(400, 'Het adres is ongeldig.');

  // Express geeft bij het lezen van de inhoud altijd een `type` mee, behalve
  // als het uitpakken van een gecomprimeerd verzoek mislukt (zlib: Z_...).
  const bijHetLezen = expose === true && (typeof type === 'string' || code?.startsWith('Z_'));
  if (!bijHetLezen || !status || status < 400 || status >= 500) return undefined;
  if (status === 413) return new ApiError(413, 'Het verzoek is te groot.');
  return new ApiError(status, 'De inhoud van het verzoek is niet leesbaar.');
}

/**
 * Een verzoek dat al vastloopt bij het inlezen: een te groot bestand,
 * onleesbare JSON, een adres met een kapot `%`-teken.
 *
 * Die fouten komen uit Express en multer, niet uit onze code, en eindigden als
 * "Interne serverfout". De gebruiker wist dan niet dat zijn foto te groot was.
 *
 * Staat vóór het foutenlogboek en Sentry: bij kapotte JSON bevat de
 * oorspronkelijke tekst een stuk van de verstuurde inhoud, en dat hoort daar
 * niet in terecht te komen.
 */
export function foutInVerzoek(err: Error, _req: Request, _res: Response, next: NextFunction): void {
  next(vertaal(err) ?? err);
}
