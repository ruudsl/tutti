/**
 * Een aangeleverde reservekopie lezen zonder hem in het geheugen te laden.
 *
 * Het terugzetten hield de upload, de ontsleutelde versie en elk uitgepakt
 * bestand tegelijk in het geheugen. Bij een paar honderd MB was dat meer dan
 * een kleine server heeft. Nu staat de zip op schijf en gaat elk bestand er
 * stukje voor stukje uit.
 */

import fs from 'fs';
import path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { crc32 } from 'zlib';
import * as yauzl from 'yauzl';
import { v4 as uuidv4 } from 'uuid';
import { FileValidationError } from '../utils/errors';

const BESCHADIGD = 'De backup is beschadigd of onvolledig. De database is niet gewijzigd.';

export interface Zipbestand {
  naam: string;
  /** De hele inhoud; alleen voor de database en het manifest. */
  lees(): Promise<Buffer>;
  /** Zet de inhoud op `doel`, dat pas verschijnt als alles binnen en goed is. */
  schrijfNaar(doel: string): Promise<void>;
}

/**
 * Een fout van het bestandssysteem (schijf vol, geen rechten) blijft wat hij
 * is; al het andere ligt aan de zip.
 */
function vertaal(fout: unknown): unknown {
  return typeof (fout as NodeJS.ErrnoException)?.syscall === 'string' ? fout : new FileValidationError(BESCHADIGD);
}

/** Laat alles door en breekt aan het eind af als de controlesom niet klopt. */
function controleerSom(verwacht: number): Transform {
  let som = 0;
  return new Transform({
    transform(blok: Buffer, _codering, klaar) {
      som = crc32(blok, som);
      klaar(null, blok);
    },
    flush(klaar) {
      klaar(som === verwacht ? null : new Error('Controlesom klopt niet'));
    },
  });
}

/** Open de zip, geef de bestanden aan `werk` en sluit hem daarna altijd. */
export async function metReservekopie<T>(pad: string, werk: (bestanden: Zipbestand[]) => Promise<T>): Promise<T> {
  let zip: yauzl.ZipFile | undefined;
  try {
    const bestanden: Zipbestand[] = [];
    try {
      // decodeStrings uit: anders weigert yauzl de hele zip om één naam met
      // `..` erin. Zo'n naam wordt bij het terugzetten zelf overgeslagen.
      zip = await yauzl.openPromise(pad, { autoClose: false, lazyEntries: true, decodeStrings: false });
      for await (const ingang of zip.eachEntry()) {
        const naam = yauzl.getFileNameLowLevel(
          ingang.generalPurposeBitFlag,
          ingang.fileNameRaw,
          ingang.extraFields,
          false,
        );
        if (!naam.endsWith('/')) bestanden.push(maakZipbestand(zip, ingang, naam));
      }
    } catch (fout) {
      throw vertaal(fout);
    }
    return await werk(bestanden);
  } finally {
    zip?.close();
  }
}

function maakZipbestand(zip: yauzl.ZipFile, ingang: yauzl.Entry, naam: string): Zipbestand {
  return {
    naam,
    async lees() {
      try {
        const delen: Buffer[] = [];
        await pipeline(
          await zip.openReadStreamPromise(ingang),
          controleerSom(ingang.crc32),
          async (stroom: AsyncIterable<Buffer>) => {
            for await (const deel of stroom) delen.push(deel);
          },
        );
        return Buffer.concat(delen);
      } catch (fout) {
        throw vertaal(fout);
      }
    },
    async schrijfNaar(doel) {
      // Eerst ernaast en dan hernoemen: breekt het af, dan staat er geen half
      // bestand op de plek van een goed.
      const ernaast = `${doel}.${uuidv4()}.herstel`;
      try {
        await fs.promises.mkdir(path.dirname(doel), { recursive: true });
        await pipeline(
          await zip.openReadStreamPromise(ingang),
          controleerSom(ingang.crc32),
          fs.createWriteStream(ernaast),
        );
        await fs.promises.rename(ernaast, doel);
      } catch (fout) {
        await fs.promises.rm(ernaast, { force: true });
        throw vertaal(fout);
      }
    },
  };
}
