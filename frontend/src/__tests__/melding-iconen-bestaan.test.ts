/**
 * Een pushmelding zonder eigen plaatje valt terug op een plaatje van de app.
 * Bestaat dat bestand niet, dan toont Android een grijs vlakje en merkt niemand
 * waarom: de service worker meldt geen fout.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import nl from '../locales/nl.json';
import en from '../locales/en.json';
import de from '../locales/de.json';

const bron = readFileSync(resolve(__dirname, '../sw-custom.ts'), 'utf8');
const plaatjes = [...bron.matchAll(/'(\/icons\/[^']+)'/g)].map(([, pad]) => pad);

describe('plaatjes bij een pushmelding', () => {
  it('noemt een plaatje en een badge', () => {
    expect(plaatjes.length).toBeGreaterThanOrEqual(2);
  });

  it.each(plaatjes)('%s staat in de map public', (pad) => {
    expect(existsSync(resolve(__dirname, `../../public${pad}`))).toBe(true);
  });
});

describe('aantal titels bij een muzieklijst', () => {
  it.each([
    ['nl', nl],
    ['en', en],
    ['de', de],
  ])('heeft in %s een eigen vorm voor één titel', (_taal, teksten) => {
    expect(teksten.myMusic).toHaveProperty('titlesForYou_one');
    expect(teksten.myMusic).toHaveProperty('titlesForYou_other');
  });
});
