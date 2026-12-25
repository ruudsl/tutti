/** Een kleurknop heette voor een schermlezer "#ef4444". Elke knop heeft nu een naam. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import nl from '../../locales/nl.json';
import { kleurnaam } from '../kleurnaam';

const bron = resolve(__dirname, '../..');
const t = (sleutel: string) => (nl.kleuren as Record<string, string>)[sleutel.replace('kleuren.', '')];

describe('kleurnaam', () => {
  it.each([
    ['pages/Tasks.tsx', /LIST_COLORS = \[([^\]]*)\]/],
    ['components/PdfViewer.tsx', /\{\[('#[^\]]*)\]\.map\(\(color\)/],
  ])('kent elke kleur in %s', (bestand, patroon) => {
    const lijst =
      readFileSync(resolve(bron, bestand), 'utf8')
        .match(patroon)?.[1]
        .match(/#[0-9a-f]{6}/g) ?? [];
    expect(lijst.length).toBeGreaterThan(4);
    const namen = lijst.map((hex) => kleurnaam(t, hex));
    expect(namen.filter((naam) => !naam || naam.startsWith('#'))).toEqual([]);
    expect(new Set(namen).size).toBe(namen.length);
  });
});
