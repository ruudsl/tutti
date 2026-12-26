/** Geen van beide images draait zijn hoofdproces als root. */

import fs from 'fs';
import path from 'path';
import { it, expect } from 'vitest';

const HOOFDMAP = path.resolve(__dirname, '../../..');

it.each(['backend/Dockerfile', 'frontend/Dockerfile'])('%s eindigt met een gewone gebruiker', (bestand) => {
  const regels = fs.readFileSync(path.join(HOOFDMAP, bestand), 'utf8').split('\n');
  // Alleen het laatste bouwdeel telt: dat is het image dat draait.
  const laatste = regels.slice(regels.findLastIndex((regel) => regel.startsWith('FROM ')));
  const gebruiker = laatste.filter((regel) => regel.startsWith('USER ')).at(-1);

  expect(gebruiker).toBeDefined();
  expect(gebruiker).not.toMatch(/^USER (root|0)\b/);
});
