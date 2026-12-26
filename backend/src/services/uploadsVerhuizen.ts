/**
 * Haalt bestanden op die een eerdere versie buiten UPLOAD_DIR bewaarde.
 *
 * Alleen wat een rij in de database noemt gaat mee. Zo komt er niets terug dat
 * iemand heeft gewist, en raakt een proefomgeving met een eigen database de
 * bestanden van een andere niet aan.
 */

import fs from 'fs';
import path from 'path';
import db from '../database/connection';
import logger from '../utils/logger';
import { eerdereUploadMappen, mailbijlagenMap, mp3Map, opnameMap, wikiMap } from '../utils/opslagmappen';

const SOORTEN: { submap: string; nu: () => string; sql: string }[] = [
  { submap: 'mp3', nu: mp3Map, sql: 'SELECT mp3_file_path AS pad FROM music_titles WHERE mp3_file_path IS NOT NULL' },
  { submap: 'recordings', nu: opnameMap, sql: 'SELECT file_path AS pad FROM audio_recordings' },
  { submap: 'wiki', nu: wikiMap, sql: 'SELECT file_path AS pad FROM wiki_attachments' },
  { submap: 'email-attachments', nu: mailbijlagenMap, sql: 'SELECT filename AS pad FROM email_campaign_attachments' },
];

function verplaats(van: string, naar: string): void {
  try {
    fs.renameSync(van, naar);
  } catch (fout) {
    // Een volume is een andere schijf, en daar kan een bestand niet naartoe hernoemd worden.
    if ((fout as NodeJS.ErrnoException).code !== 'EXDEV') throw fout;
    fs.copyFileSync(van, naar, fs.constants.COPYFILE_EXCL);
    fs.unlinkSync(van);
  }
}

/** @returns hoeveel bestanden er zijn verplaatst. */
export function verhuisUploads(): number {
  let verplaatst = 0;
  for (const { submap, nu, sql } of SOORTEN) {
    const doel = path.resolve(nu());
    const oud = eerdereUploadMappen()
      .map((map) => path.join(map, submap))
      .filter((map) => map !== doel && fs.existsSync(map));
    if (oud.length === 0) continue;

    for (const { pad } of db.prepare(sql).all() as { pad: string }[]) {
      const naam = path.basename(pad);
      const nieuw = path.join(doel, naam);
      const bron = oud.map((map) => path.join(map, naam)).find((kandidaat) => fs.existsSync(kandidaat));
      if (!bron || fs.existsSync(nieuw)) continue;
      try {
        fs.mkdirSync(doel, { recursive: true });
        verplaats(bron, nieuw);
        verplaatst += 1;
      } catch (fout) {
        logger.error('Bestand kon niet naar UPLOAD_DIR worden verplaatst', { bron, fout: (fout as Error).message });
      }
    }
  }
  if (verplaatst > 0) logger.info(`${verplaatst} bestanden verplaatst naar UPLOAD_DIR`);
  return verplaatst;
}
