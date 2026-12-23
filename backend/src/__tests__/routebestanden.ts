/**
 * De bronbestanden van de routes, voor tests die ze nalezen.
 *
 * Een grote router staat in een eigen map (routes/tickets/) met een index.ts
 * die de delen aan elkaar hangt. Wie alleen `routes/*.ts` leest, slaat die
 * delen over zonder dat iemand het merkt.
 */

import fs from 'fs';
import path from 'path';

export const ROUTES_MAP = path.join(__dirname, '../routes');

/** Elk bestand, ook in een map; `tickets/scannen.ts`. */
export function routebestanden(map: string = ROUTES_MAP): string[] {
  return (fs.readdirSync(map, { recursive: true }) as string[])
    .filter((naam) => naam.endsWith('.ts') && !naam.includes('__tests__'))
    .sort();
}

/** Elke router zoals index.ts hem importeert: `users.ts` of de map `tickets`. */
export function routers(): string[] {
  return fs
    .readdirSync(ROUTES_MAP, { withFileTypes: true })
    .filter((ding) => (ding.isDirectory() ? ding.name !== '__tests__' : ding.name.endsWith('.ts')))
    .map((ding) => ding.name)
    .sort();
}

/** De bron van een router; bij een map de delen achter elkaar, op volgorde van aanhaken. */
export function bronVanRouter(naam: string): string {
  const pad = path.join(ROUTES_MAP, naam);
  if (!fs.statSync(pad).isDirectory()) return fs.readFileSync(pad, 'utf-8');

  const index = fs.readFileSync(path.join(pad, 'index.ts'), 'utf-8');
  const delen = [...index.matchAll(/^router\.use\((\w+)\);$/gm)].map(([, deel]) => {
    const herkomst = index.match(new RegExp(`import ${deel} from '\\./([\\w-]+)'`));
    if (!herkomst) throw new Error(`Onbekend deel ${deel} in ${naam}/index.ts`);
    return fs.readFileSync(path.join(pad, `${herkomst[1]}.ts`), 'utf-8');
  });
  if (delen.length === 0) throw new Error(`Geen delen gevonden in ${naam}/index.ts`);
  return [index, ...delen].join('\n');
}
