/**
 * De API-beschrijving (OpenAPI), opgebouwd uit de routes die er echt zijn.
 *
 * Alles wat de code zelf al weet komt uit de code: het pad, de parameters, wie
 * erbij mag, welke module aan moet staan en welke velden een verzoek heeft. De
 * `@swagger`-blokken bij de routes vullen dat aan met uitleg en voorbeelden.
 * Een route zonder zo'n blok staat er dus ook in.
 */

import type { Express } from 'express';
import { z } from 'zod';
import { kenmerkVan, type Kenmerk } from './kenmerken';

type Methode = 'get' | 'post' | 'put' | 'patch' | 'delete';
const METHODES: readonly string[] = ['get', 'post', 'put', 'patch', 'delete'];

export interface Route {
  methode: Methode;
  /** Zoals Express het kent: `/api/polls/:id`. */
  pad: string;
  kenmerken: Kenmerk[];
  /** Neemt bestanden aan (multer), dus een formulier en geen JSON. */
  metBestand: boolean;
}

interface Laag {
  name: string;
  /** Het pad zoals het in de code staat. */
  rawPath: string | RegExp | (string | RegExp)[];
  /** Hangt op `/` en geldt dus voor alles eronder. */
  slash: boolean;
  matchers: ((pad: string) => unknown)[];
  handle: { stack?: Laag[] };
  route?: { path: string | RegExp | string[]; stack: { method: string; handle: unknown }[] };
}

export interface Operatie {
  summary?: string;
  description?: string;
  tags?: string[];
  security?: Record<string, string[]>[];
  parameters?: { in: string; name: string; required?: boolean; schema?: unknown }[];
  requestBody?: unknown;
  responses?: Record<string, unknown>;
}

export interface Beschrijving {
  paths?: Record<string, Record<string, Operatie>>;
  [sleutel: string]: unknown;
}

/** Het pad waarop een router hangt. */
function mountpad(laag: Laag): string {
  if (laag.slash) return '';
  if (typeof laag.rawPath !== 'string' || /[()[\]{}*+?!]/.test(laag.rawPath)) {
    throw new Error(`Mountpad met een patroon wordt niet beschreven: ${String(laag.rawPath)}`);
  }
  return laag.rawPath.replace(/\/$/, '');
}

const geldtVoor = (laag: Laag, pad: string) => laag.slash || laag.matchers.some((past) => past(pad));

/** Alle routes, met de eisen van elke laag waar een verzoek eerst langs komt. */
export function alleRoutes(app: Express): Route[] {
  const routes: Route[] = [];
  const gezien = new Set<string>();

  const loop = (stapel: Laag[], voorvoegsel: string, eerder: Kenmerk[]) => {
    const bewakers: { laag: Laag; kenmerk: Kenmerk }[] = [];
    const geldendOp = (pad: string) => bewakers.filter(({ laag }) => geldtVoor(laag, pad || '/')).map((b) => b.kenmerk);

    for (const laag of stapel) {
      if (laag.route) {
        const paden = Array.isArray(laag.route.path) ? laag.route.path : [laag.route.path];
        for (const eigenPad of paden) {
          if (typeof eigenPad !== 'string') continue;
          const pad = (voorvoegsel + eigenPad).replace(/(.)\/$/, '$1');
          for (const methode of new Set(laag.route.stack.map((s) => s.method))) {
            // Een tweede route op hetzelfde pad komt nooit aan de beurt.
            if (!METHODES.includes(methode) || gezien.has(`${methode} ${pad}`)) continue;
            gezien.add(`${methode} ${pad}`);
            const handlers = laag.route.stack.filter((s) => s.method === methode).map((s) => s.handle);
            const eigen = handlers.map((handler) => kenmerkVan(handler));
            routes.push({
              methode: methode as Methode,
              pad,
              kenmerken: [...eerder, ...geldendOp(eigenPad), ...eigen.filter((k) => k !== undefined)],
              metBestand: handlers.some((handler) => (handler as { name?: string }).name === 'multerMiddleware'),
            });
          }
        }
      } else if (laag.name === 'router' && laag.handle.stack) {
        const eigenPad = mountpad(laag);
        loop(laag.handle.stack, voorvoegsel + eigenPad, [...eerder, ...geldendOp(eigenPad)]);
      } else {
        const kenmerk = kenmerkVan(laag.handle);
        if (kenmerk) bewakers.push({ laag, kenmerk });
      }
    }
  };

  loop((app as unknown as { router: { stack: Laag[] } }).router.stack, '', []);
  return routes;
}

/** `/api/polls/:id` wordt `/polls/{id}`: het `/api`-deel staat bij de server. */
export const openapiPad = (pad: string) =>
  pad.replace(/^\/api(?=\/|$)/, '').replace(/:(\w+)(\([^)]*\))?\??/g, '{$1}') || '/';

const WERKWOORD: Record<Methode, string> = {
  get: 'ophalen',
  post: 'aanmaken of uitvoeren',
  put: 'wijzigen',
  patch: 'wijzigen',
  delete: 'verwijderen',
};

function samenvatting(route: Route): string {
  const woorden = route.pad.split('/').filter((deel) => deel && deel !== 'api' && !deel.startsWith(':'));
  return `${woorden.join(' › ').replace(/-/g, ' ')}: ${WERKWOORD[route.methode]}`;
}

function jsonSchema(zod: z.ZodType): Record<string, unknown> {
  const { $schema: _versie, ...schema } = z.toJSONSchema(zod, {
    io: 'input',
    target: 'openapi-3.0',
    unrepresentable: 'any',
  }) as Record<string, unknown>;
  return schema;
}

const FOUT = (description: string) => ({
  description,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});

function beschrijfRoute(route: Route, geschreven: Operatie = {}): Operatie {
  const vind = <K extends keyof Kenmerk>(naam: K) =>
    route.kenmerken.map((k) => k[naam]).filter((waarde): waarde is NonNullable<Kenmerk[K]> => waarde !== undefined);
  const schemas = vind('schema');
  const body = schemas.find((s) => s.doel === 'body');
  const query = schemas.find((s) => s.doel === 'query');
  const module = vind('module')[0];

  const wie: string[] = vind('rollen').map((rollen) => `Rol: ${rollen.join(' of ')}.`);
  for (const rol of vind('minimaleRol')) wie.push(`Rol: ${rol} of hoger.`);
  const superbeheerder = vind('superbeheerder').length > 0;
  if (superbeheerder) wie.push('Alleen voor superbeheerders.');
  if (module) wie.push(`Hoort bij de module \`${module}\`; staat die uit, dan volgt 404.`);

  const aangemeld = vind('aangemeld').length > 0;
  const beperkt = superbeheerder || vind('rollen').length > 0 || vind('minimaleRol').length > 0;

  const parameters = [...(geschreven.parameters ?? [])];
  const bekend = new Set(parameters.map((p) => `${p.in} ${p.name}`));
  for (const [, naam] of openapiPad(route.pad).matchAll(/\{(\w+)\}/g)) {
    if (!bekend.has(`path ${naam}`)) {
      parameters.push({ in: 'path', name: naam, required: true, schema: { type: 'string' } });
    }
  }
  if (query) {
    const { properties = {}, required = [] } = jsonSchema(query.zod) as {
      properties?: Record<string, unknown>;
      required?: string[];
    };
    for (const [naam, schema] of Object.entries(properties)) {
      if (!bekend.has(`query ${naam}`)) {
        parameters.push({ in: 'query', name: naam, required: required.includes(naam), schema });
      }
    }
  }

  return {
    ...geschreven,
    summary: geschreven.summary ?? samenvatting(route),
    description: [geschreven.description, ...wie].filter(Boolean).join('\n\n') || undefined,
    tags: geschreven.tags ?? [route.pad.split('/').filter(Boolean)[1] ?? 'overig'],
    security: aangemeld ? [{ bearerAuth: [] }] : [],
    parameters: parameters.length > 0 ? parameters : undefined,
    // Het schema waarmee de route echt controleert gaat voor op wat ernaast is
    // opgeschreven. Alleen bij bestanden niet: die staan niet in het schema.
    requestBody:
      body && !(route.metBestand && geschreven.requestBody)
        ? {
            required: true,
            content: {
              [route.metBestand ? 'multipart/form-data' : 'application/json']: { schema: jsonSchema(body.zod) },
            },
          }
        : geschreven.requestBody,
    responses: {
      ...(body || query ? { 400: FOUT('De invoer klopt niet.') } : {}),
      ...(aangemeld ? { 401: FOUT('Niet aangemeld.') } : {}),
      ...(beperkt ? { 403: FOUT('Onvoldoende rechten.') } : {}),
      ...(module ? { 404: FOUT('Niet gevonden, of de module staat uit.') } : {}),
      ...(geschreven.responses ?? { 200: { description: 'Gelukt.' } }),
    },
  };
}

/** Vult de beschrijving uit de `@swagger`-blokken aan tot elke route erin staat. */
export function bouwOpenApi(app: Express, geschreven: Beschrijving): Beschrijving {
  const paths: Record<string, Record<string, Operatie>> = {};
  for (const route of alleRoutes(app)) {
    if (!route.pad.startsWith('/api/')) continue;
    const pad = openapiPad(route.pad);
    (paths[pad] ??= {})[route.methode] = beschrijfRoute(route, geschreven.paths?.[pad]?.[route.methode]);
  }
  return { ...geschreven, paths };
}

/** Beschreven routes die niet (meer) bestaan. */
export function beschrevenZonderRoute(app: Express, geschreven: Beschrijving): string[] {
  const echt = new Set(alleRoutes(app).map((route) => `${route.methode} ${openapiPad(route.pad)}`));
  return Object.entries(geschreven.paths ?? {})
    .flatMap(([pad, methodes]) => Object.keys(methodes).map((methode) => `${methode} ${pad}`))
    .filter((route) => METHODES.includes(route.split(' ')[0]) && !echt.has(route))
    .sort();
}
