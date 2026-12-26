/**
 * De bestanden in een reservekopie die geen partij (pdf) of mp3 van een titel
 * zijn: profielfoto's, logo's, opnames, MusicXML en de bijlagen van de wiki en
 * van mailcampagnes.
 *
 * Tot december 2026 zaten die niet in de zip. Een teruggezette installatie had
 * dan wel de rijen in de database, maar niet de bestanden erbij.
 *
 * Er staat hier met opzet geen lijst van mappen. Alles onder de uploadmap gaat
 * mee, behalve wat hieronder is uitgezonderd: een nieuwe soort upload zit er
 * dan vanzelf in, in plaats van stilletjes te ontbreken.
 *
 * In de zip staan ze onder `bestanden/`, met hun eigen naam. Een oudere versie
 * van Tutti kent die map niet en slaat hem over.
 */

import fs from 'fs';
import path from 'path';
import config from '../config';
import { getBackupDir } from '../scheduler/backup';
import { mp3Map, musicxmlMap, uploadMap } from '../utils/opslagmappen';

const VOORVOEGSEL = 'bestanden/';

/**
 * De mappen waar uploads staan. Mp3's en MusicXML kunnen met een eigen
 * instelling buiten de uploadmap liggen; daarom een naam per map en geen pad.
 */
const wortels = (): Record<string, string> => ({
  uploads: path.resolve(uploadMap()),
  mp3: path.resolve(mp3Map()),
  musicxml: path.resolve(musicxmlMap()),
});

export interface OverigBestand {
  /** Waar het op schijf staat. */
  pad: string;
  /** De naam in de zip. */
  naam: string;
  omvang: number;
}

/** Alle uploads die niet al als partij of mp3 in de reservekopie zitten. */
export function overigeBestanden(): OverigBestand[] {
  const mappen = wortels();
  const databasebestand = path.resolve(config.dbPath);
  const overslaan = new Set([
    ...Object.values(mappen),
    // Voorbeeldplaatjes maakt de server zelf opnieuw (routes/thumbnails.ts).
    path.join(mappen.uploads, 'thumbnails'),
    // Alleen van belang als iemand die binnen de uploadmap heeft gezet: anders
    // bevat elke reservekopie alle vorige.
    path.resolve(getBackupDir()),
  ]);
  const gevonden: OverigBestand[] = [];

  const loop = (map: string, naam: string): void => {
    for (const ingang of fs.readdirSync(map, { withFileTypes: true })) {
      const pad = path.join(map, ingang.name);
      if (ingang.isDirectory()) {
        if (!overslaan.has(pad)) loop(pad, `${naam}/${ingang.name}`);
        continue;
      }
      if (!ingang.isFile() || pad.startsWith(databasebestand)) continue;
      // Deze zitten er al in, onder een leesbare naam.
      if (map === mappen.uploads && ingang.name.endsWith('.pdf')) continue;
      if (map === mappen.mp3 && ingang.name.endsWith('.mp3')) continue;

      const gegevens = fs.statSync(pad, { throwIfNoEntry: false });
      // Net verwijderd door iemand die gewoon aan het werk is.
      if (!gegevens) continue;
      gevonden.push({ pad, naam: `${VOORVOEGSEL}${naam}/${ingang.name}`, omvang: gegevens.size });
    }
  };

  const bezocht = new Set<string>();
  for (const [naam, map] of Object.entries(mappen)) {
    if (bezocht.has(map) || !fs.existsSync(map)) continue;
    bezocht.add(map);
    loop(map, naam);
  }
  return gevonden;
}

export const isOverigBestand = (naam: string): boolean => naam.startsWith(VOORVOEGSEL);

/**
 * Waar een bestand uit `bestanden/` hoort te komen, of null als de naam niet
 * deugt.
 *
 * De naam komt uit een aangeleverd zipbestand. Elk deel moet daarom een gewone
 * naam zijn, en het geheel moet binnen de map vallen waar het zegt te horen.
 */
export function doelVanOverigBestand(naam: string): string | null {
  const [soort, ...delen] = naam.slice(VOORVOEGSEL.length).split('/');
  const mappen = wortels();
  if (!Object.hasOwn(mappen, soort) || delen.length === 0) return null;
  if (delen.some((deel) => !deel || deel === '.' || deel === '..' || /[\\\0]/.test(deel))) return null;

  const doel = path.resolve(mappen[soort], ...delen);
  return doel.startsWith(mappen[soort] + path.sep) ? doel : null;
}

/**
 * Geluid, beeld en ingepakte documenten zijn al samengeperst. Dat nog eens
 * doen kost veel tijd en levert niets op.
 */
export const isAlSamengeperst = (naam: string): boolean =>
  /\.(mp3|m4a|aac|ogg|opus|webm|mp4|mov|flac|jpe?g|png|gif|webp|avif|heic|mxl|zip|docx|xlsx|pptx)$/i.test(naam);
