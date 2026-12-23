/** Wat meer dan een onderdeel van de bladmuziek gebruikt. */

import path from 'path';
import fs from 'fs';
import { bestandInMap } from '../../utils/bestandInMap';
import logger from '../../utils/logger';

// Setup upload directory
export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../../uploads');

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

/** Wist een bestand uit `map`; alleen de bestandsnaam telt. Lukt het niet, dan staat dat in het logboek. */
export async function deleteFile(map: string, bestand: string): Promise<void> {
  try {
    const filePath = bestandInMap(map, bestand);
    if (fs.existsSync(filePath)) {
      await fs.promises.unlink(filePath);
      logger.info(`File deleted: ${filePath}`);
    }
  } catch (error) {
    logger.error(`Failed to delete file: ${bestand}`, { error });
  }
}
