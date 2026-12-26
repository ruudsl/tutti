/**
 * Alle uploads horen onder UPLOAD_DIR, en wat een eerdere versie elders zette
 * komt bij het opstarten mee.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import '../setup';
import db from '../../database/connection';
import * as mappen from '../../utils/opslagmappen';
import { verhuisUploads } from '../../services/uploadsVerhuizen';
import { createTestEnvironment } from '../testUtils';

let basis: string;
let oud: string;
let nieuw: string;
let verenigingId: string;
let lidId: string;

beforeEach(() => {
  basis = fs.mkdtempSync(path.join(os.tmpdir(), 'tutti-opslag-'));
  oud = path.join(basis, 'werkmap', 'uploads');
  nieuw = path.join(basis, 'schijf');
  fs.mkdirSync(path.join(oud, 'recordings'), { recursive: true });
  vi.stubEnv('UPLOAD_DIR', nieuw);
  vi.stubEnv('MP3_UPLOAD_DIR', '');
  vi.stubEnv('MUSICXML_UPLOAD_DIR', '');
  vi.spyOn(process, 'cwd').mockReturnValue(path.dirname(oud));
  const omgeving = createTestEnvironment();
  verenigingId = omgeving.association.id;
  lidId = omgeving.memberUser.id;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(basis, { recursive: true, force: true });
});

function opname(naam: string): void {
  db.prepare(
    `INSERT INTO audio_recordings (id, association_id, title, file_path, file_size, duration_seconds, recorded_by) VALUES (?, ?, 'Opname', ?, 6, 1, ?)`,
  ).run(uuidv4(), verenigingId, `/uploads/recordings/${naam}`, lidId);
}

describe('uploads in de vaste opslag', () => {
  it('zet elke soort onder UPLOAD_DIR, tenzij een eigen map is ingesteld', () => {
    const { mp3Map, musicxmlMap, opnameMap, wikiMap, mailbijlagenMap } = mappen;
    for (const map of [mp3Map, musicxmlMap, opnameMap, wikiMap, mailbijlagenMap]) {
      expect(path.dirname(map())).toBe(nieuw);
    }
    vi.stubEnv('MP3_UPLOAD_DIR', '/ergens/mp3');
    expect(mp3Map()).toBe('/ergens/mp3');
  });

  it('verhuist een bestand dat in de database staat, en laat de rest liggen', () => {
    opname('bekend.webm');
    fs.writeFileSync(path.join(oud, 'recordings', 'bekend.webm'), 'muziek');
    fs.writeFileSync(path.join(oud, 'recordings', 'gewist.webm'), 'oud');

    expect(verhuisUploads()).toBe(1);
    expect(fs.readFileSync(path.join(nieuw, 'recordings', 'bekend.webm'), 'utf8')).toBe('muziek');
    expect(fs.readdirSync(path.join(oud, 'recordings'))).toEqual(['gewist.webm']);
    // Bij de volgende start is er niets meer te doen.
    expect(verhuisUploads()).toBe(0);
  });

  it('kopieert als de vaste opslag een andere schijf is', () => {
    opname('bekend.webm');
    fs.writeFileSync(path.join(oud, 'recordings', 'bekend.webm'), 'muziek');
    vi.spyOn(fs, 'renameSync').mockImplementation(() => {
      throw Object.assign(new Error('andere schijf'), { code: 'EXDEV' });
    });

    expect(verhuisUploads()).toBe(1);
    expect(fs.readFileSync(path.join(nieuw, 'recordings', 'bekend.webm'), 'utf8')).toBe('muziek');
    expect(fs.existsSync(path.join(oud, 'recordings', 'bekend.webm'))).toBe(false);
  });

  it('overschrijft nooit een bestand dat er al staat', () => {
    opname('bekend.webm');
    fs.writeFileSync(path.join(oud, 'recordings', 'bekend.webm'), 'oud');
    fs.mkdirSync(path.join(nieuw, 'recordings'), { recursive: true });
    fs.writeFileSync(path.join(nieuw, 'recordings', 'bekend.webm'), 'nieuw');

    expect(verhuisUploads()).toBe(0);
    expect(fs.readFileSync(path.join(nieuw, 'recordings', 'bekend.webm'), 'utf8')).toBe('nieuw');
  });

  it('kent geen andere plek meer die in de werkmap schrijft', () => {
    const bron = path.resolve(__dirname, '../..');
    const fout: string[] = [];
    for (const map of ['routes', 'services', 'scheduler']) {
      for (const naam of fs.readdirSync(path.join(bron, map), { recursive: true }) as string[]) {
        if (!naam.endsWith('.ts')) continue;
        if (/process\.cwd\(\),\s*'uploads'/.test(fs.readFileSync(path.join(bron, map, naam), 'utf8'))) fout.push(naam);
      }
    }
    expect(fout).toEqual([]);
  });
});
