/**
 * Een app met precies de routers uit `src/index.ts`, op dezelfde paden en in
 * dezelfde volgorde.
 *
 * `index.ts` zelf importeren kan niet: dat start de server en de
 * achtergrondtaken. Een eigen lijst zou weer uit de pas gaan lopen, dus de
 * mounts komen uit de bron.
 */

import fs from 'fs';
import path from 'path';
import express, { type Express, type RequestHandler } from 'express';
import { vi } from 'vitest';
import { optionalAuth } from '../../middleware/auth';
import { requireModule } from '../../middleware/requireModule';

const BRON = path.resolve(__dirname, '../..');

export async function appUitIndex(): Promise<Express> {
  const index = fs.readFileSync(path.join(BRON, 'index.ts'), 'utf8');
  const app = express();

  const herkomst = new Map<string, { bestand: string; naam: string }>();
  for (const [, standaard, namen, bestand] of index.matchAll(
    /^import (?:(\w+))?(?:, )?(?:\{([^}]*)\})? from '\.\/(routes\/[^']+)';$/gm,
  )) {
    if (standaard) herkomst.set(standaard, { bestand, naam: 'default' });
    for (const naam of (namen ?? '').split(',').map((n) => n.trim())) if (naam) herkomst.set(naam, { bestand, naam });
  }

  for (const [, pad, rest] of index.matchAll(/^app\.use\('(\/api[^']*)', ([^;]*)\);/gm)) {
    // Een lezer van de ruwe body en de 404 achteraan zijn geen router.
    if (rest.startsWith('express.') || rest === 'notFoundHandler') continue;
    const keten: RequestHandler[] = [];
    for (const deel of rest.split(', ')) {
      const module = /^requireModule\('([\w-]+)'\)$/.exec(deel);
      const router = herkomst.get(deel);
      if (module) keten.push(requireModule(module[1]) as RequestHandler);
      else if (deel === 'optionalAuth') keten.push(optionalAuth as RequestHandler);
      // importActual: setup.ts vervangt routes/audit-logs door een lege versie.
      else if (router)
        keten.push(
          (await vi.importActual<Record<string, RequestHandler>>(path.join(BRON, router.bestand)))[router.naam],
        );
      else if (!/Limiter$/.test(deel)) throw new Error(`Onbekend onderdeel in index.ts: ${deel} op ${pad}`);
    }
    if (keten.length > 0) app.use(pad, ...keten);
  }
  return app;
}
