/**
 * scripts/backup.sh en scripts/restore.sh met --docker.
 *
 * Beide deden het niet: `backup.sh --docker` wilde een map maken die "--docker"
 * heet, en restore.sh wiste eerst alle uploads en noemde een mislukte kopie
 * daarna geslaagd. Hier staat er een nagemaakte `docker` op het pad, die de
 * opdrachten uitvoert in een tijdelijke map in plaats van in een container.
 */
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const scripts = resolve(__dirname, '../../../../scripts');
const DATABASE = 'SQLite format 3\0inhoud van de vereniging';

/** Logt elke aanroep en voert `exec` en `run` uit als gewone opdracht. */
const NAGEMAAKTE_DOCKER = `#!/bin/bash
echo "$*" | head -1 >> "$LOGBOEK"
shift
case "$1" in
  ps) echo backend ;;
  exec | run) while [ "$1" != sh ]; do shift; done; exec "$@" ;;
esac
`;

let map: string;
let omgeving: NodeJS.ProcessEnv;
const pad = (...delen: string[]) => join(map, ...delen);
const draai = (script: string, args: string[], input = '') =>
  spawnSync('bash', [join(scripts, script), ...args], { env: omgeving, input, encoding: 'utf8' });
const archief = () => pad('back-ups', readdirSync(pad('back-ups'))[0]);

beforeEach(() => {
  map = mkdtempSync(join(tmpdir(), 'tutti-back-up-'));
  for (const naam of ['bin', 'data', 'uploads/map met spatie']) mkdirSync(pad(naam), { recursive: true });
  for (const [naam, inhoud] of [
    ['docker', NAGEMAAKTE_DOCKER],
    ['chown', '#!/bin/sh\n'],
  ]) {
    writeFileSync(pad('bin', naam), inhoud);
    chmodSync(pad('bin', naam), 0o755);
  }
  writeFileSync(pad('data/tutti.db'), DATABASE);
  writeFileSync(pad('uploads/map met spatie/partij.pdf'), 'partij');
  omgeving = {
    PATH: `${pad('bin')}:${process.env.PATH}`,
    TMPDIR: map,
    LOGBOEK: pad('logboek'),
    DB_PATH: pad('data/tutti.db'),
    UPLOAD_DIR: pad('uploads'),
  };
});

afterEach(() => rmSync(map, { recursive: true, force: true }));

describe('back-up maken met --docker', () => {
  it.each([
    ['de map eerst', (doel: string) => [doel, '--docker']],
    ['--docker eerst', (doel: string) => ['--docker', doel]],
  ])('lukt met %s', (_volgorde, args) => {
    const uitkomst = draai('backup.sh', args(pad('back-ups')));

    expect(uitkomst.stderr).toBe('');
    expect(uitkomst.status).toBe(0);
    expect(readdirSync(pad('back-ups'))).toHaveLength(1);
  });

  it('mislukt hoorbaar als de database niet te lezen is', () => {
    writeFileSync(pad('data/tutti.db'), '');

    expect(draai('backup.sh', [pad('back-ups'), '--docker']).status).not.toBe(0);
    expect(readdirSync(pad('back-ups'))).toHaveLength(0);
  });
});

describe('back-up terugzetten met --docker', () => {
  beforeEach(() => {
    draai('backup.sh', [pad('back-ups'), '--docker']);
    writeFileSync(pad('data/tutti.db'), 'kapot');
    rmSync(pad('uploads/map met spatie'), { recursive: true });
    writeFileSync(pad('uploads/later.pdf'), 'later');
  });

  it('zet de database en de uploads terug, en laat latere uploads staan', () => {
    const uitkomst = draai('restore.sh', [archief(), '--docker'], 'yes\n');

    expect(uitkomst.status).toBe(0);
    expect(readFileSync(pad('data/tutti.db'), 'utf8')).toBe(DATABASE);
    expect(readFileSync(pad('uploads/map met spatie/partij.pdf'), 'utf8')).toBe('partij');
    expect(existsSync(pad('uploads/later.pdf'))).toBe(true);
    expect(readdirSync(pad('data')).some((naam) => naam.startsWith('tutti.db.pre-restore.'))).toBe(true);
  });

  it('start de backend weer, ook als het terugzetten mislukt', () => {
    writeFileSync(pad('bin/tar'), '#!/bin/sh\ncase "$*" in *.herstel*) exit 1;; esac\nexec /bin/tar "$@"\n');
    chmodSync(pad('bin/tar'), 0o755);

    const uitkomst = draai('restore.sh', [archief(), '--docker'], 'yes\n');

    expect(uitkomst.status).not.toBe(0);
    expect(uitkomst.stdout).not.toContain('completed successfully');
    expect(readFileSync(pad('data/tutti.db'), 'utf8')).toBe('kapot');
    expect(readFileSync(pad('logboek'), 'utf8').trim().split('\n').at(-1)).toBe('compose start backend');
  });
});
