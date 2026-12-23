// @vitest-environment node
/**
 * Contracttest: elk verzoek van de frontend past bij een route van de backend.
 *
 * De vaakst gerepareerde fout in deze repository is een scherm dat iets
 * opvraagt wat er niet is (404), wat de rol niet mag (403) of wat bij een
 * uitgezette module hoort (404). De schermtests zien dat niet, want die
 * vervangen de api-laag. Zie f878c2d, f69b183, b4a11d7, b2aa8a7 en 0ef740f.
 *
 * Laag 1 is volledig: elke aanroep van de axios-client en elk adres dat met
 * `/api/` begint wordt uit de broncode gelezen en naast de routetabel gelegd
 * die index.ts en de routers samen vormen, op volgorde van registratie.
 *
 * Laag 2 loopt per pagina uit App.tsx, per rol die haar ziet, na welke
 * verzoeken er bij het laden vertrekken, en of de backend die toestaat.
 *
 * Wat hier NIET onder valt:
 * - Wat pas na een klik gebeurt: een venster dat opengaat, een ander tabblad,
 *   een opgeslagen formulier. Het pad is dan wel gecontroleerd (laag 1), de
 *   rol niet. Of een knop voor een rol zichtbaar is, staat vaak ergens anders
 *   dan het verzoek erachter; dat gaf te veel valse meldingen.
 * - Rolcontroles in het lichaam van een route in plaats van via requireRole.
 * - Wat er in een verzoek of antwoord zit; alleen methode, pad en toegang.
 * - Onderdelen die alleen een superbeheerder ziet.
 * - Menu tegenover route: dat bewaakt Layout.navigatie.test.tsx.
 *
 * Tegen oude code draaien, om te zien dat hij een bekende fout vindt:
 *   git archive <sha>^ frontend/src backend/src | tar -x -C /tmp/oud
 *   CONTRACT_WORTEL=/tmp/oud npx vitest run src/api/__tests__/verzoeken-passen-bij-de-backend.test.ts
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { join } from 'node:path';
import { Broncode } from './contract/bron';
import { Backendroutes } from './contract/backendroutes';
import { Apiaanroepen, alsPad } from './contract/apiaanroepen';
import { leesPaginas, zoekBotsingen, type Botsing } from './contract/paginas';

const WORTEL = process.env.CONTRACT_WORTEL ?? join(process.cwd(), '..');

/*
 * De lijsten hieronder kunnen alleen korter worden: een nieuwe fout laat de
 * test falen, en een regel die nergens meer op slaat ook.
 */

/** Aanroepen waarvan het pad niet uit de broncode is af te leiden, met de reden. */
const NIET_TE_BEPALEN: Record<string, string> = {
  'components/PdfThumbnail.tsx: src': 'het pad van de pdf komt als eigenschap binnen',
  'lib/offlineDb.ts: pad': 'de soort komt uit de wachtrij; de drie paden staan in PADEN',
  'lib/offlineDb.ts: `${pad}/${id}`': 'zelfde',
};

/** Laag 1: verzoeken naar een route die er niet is. Echte fouten, nog te herstellen. */
const BEKENDE_ONTBREKENDE_ROUTES: Record<string, string> = {};

/** Laag 2: verzoeken die de backend weigert. Echte fouten, nog te herstellen. */
const BEKENDE_BOTSINGEN: Record<string, string> = {};

/** Laag 2: meldingen die bij nazien geen fout zijn, omdat de code het op een manier regelt die hier niet te volgen is. */
const ONTERECHT: Record<string, string> = {
  '/: 404 zonder module practice op GET /api/practice/stats door PracticeProgressWidget':
    'useDashboardWidgets laat het vak weg via WIDGET_MODULE; het vak zelf vraagt niet naar de module',
  '/: 404 zonder module tasks op GET /api/tasks/summary door TasksWidget': 'zelfde, voor het vak met taken',
};

/** Laag 1 op een frontend en een backend: wat niet klopt, met waar het staat. */
function vergelijkPaden(api: Apiaanroepen, backend: Backendroutes) {
  const ontbreekt = new Map<string, string>();
  const onbepaald = new Map<string, string>();
  for (const { methode, varianten, reden, plek, tekst } of api.aanroepen) {
    const bestand = plek.replace(/:\d+$/, '');
    if (reden) onbepaald.set(`${bestand}: ${tekst}`, `${plek}: ${reden}`);
    for (const variant of varianten) {
      const sleutel = `${bestand}: ${methode.toUpperCase()} ${alsPad(variant)}`;
      const treffer = backend.zoekRoute(methode, variant);
      if (!treffer) ontbreekt.set(sleutel, `${plek}: geen route`);
      else if (treffer.opgevangen.length > 0) {
        ontbreekt.set(
          sleutel,
          `${plek}: "${treffer.opgevangen}" wordt opgevangen door ${treffer.route} (${treffer.plek})`,
        );
      }
    }
  }
  return { ontbreekt, onbepaald };
}

const nieuw = (gevonden: Map<string, string>, ...lijsten: Record<string, string>[]) =>
  [...gevonden].filter(([sleutel]) => !lijsten.some((lijst) => sleutel in lijst)).map((regel) => regel.join('\n    '));

const verdwenen = (gevonden: Map<string, string>, ...lijsten: Record<string, string>[]) =>
  lijsten.flatMap((lijst) => Object.keys(lijst)).filter((sleutel) => !gevonden.has(sleutel));

const alsMap = (botsingen: Botsing[]) =>
  new Map(botsingen.map((b) => [b.sleutel, `${b.zeker ? '' : 'mogelijk, afhankelijk van gegevens: '}${b.uitleg}`]));

describe('verzoeken van de frontend passen bij de backend', () => {
  let backend: Backendroutes;
  let api: Apiaanroepen;
  let paden: ReturnType<typeof vergelijkPaden>;
  let paginas: ReturnType<typeof leesPaginas>;
  let botsingen: Map<string, string>;
  let nagelopen: number;

  beforeAll(() => {
    backend = new Backendroutes(new Broncode(join(WORTEL, 'backend', 'src')));
    const bron = new Broncode(join(WORTEL, 'frontend', 'src'));
    api = new Apiaanroepen(bron);
    paden = vergelijkPaden(api, backend);
    paginas = leesPaginas(bron, api);
    const uitkomst = zoekBotsingen(bron, api, backend, paginas.paginas);
    botsingen = alsMap(uitkomst.botsingen);
    nagelopen = uitkomst.nagelopen;
  }, 60_000);

  it('leest de hele backend en de hele frontend', () => {
    // Ondergrenzen, ruim onder de stand bij het schrijven (981 routes, 906
    // aanroepen, 93 pagina's, 168 verzoeken bij het laden). Ze vangen een lezer
    // die door een andere schrijfwijze ineens weinig meer ziet.
    expect(backend.aantalRoutes).toBeGreaterThan(900);
    expect(api.aanroepen.length).toBeGreaterThan(800);
    expect(paginas.paginas.length).toBeGreaterThan(80);
    expect(nagelopen).toBeGreaterThan(140);
    // Elke requireRole en requireModule hoort bij een route die gelezen is.
    expect(backend.losseWachten).toEqual([]);
  });

  it('heeft geen aanroep waarvan het pad stilletjes is overgeslagen', () => {
    expect(nieuw(paden.onbepaald, NIET_TE_BEPALEN)).toEqual([]);
    expect(verdwenen(paden.onbepaald, NIET_TE_BEPALEN)).toEqual([]);
  });

  it('vraagt geen pad op dat de backend niet kent', () => {
    expect(nieuw(paden.ontbreekt, BEKENDE_ONTBREKENDE_ROUTES)).toEqual([]);
  });

  it('haalt bij het laden van een pagina niets op wat de rol of de module niet toestaat', () => {
    expect(nieuw(botsingen, BEKENDE_BOTSINGEN, ONTERECHT)).toEqual([]);
  });

  it('heeft geen regels op de lijsten die al zijn hersteld', () => {
    expect(verdwenen(paden.ontbreekt, BEKENDE_ONTBREKENDE_ROUTES)).toEqual([]);
    expect(verdwenen(botsingen, BEKENDE_BOTSINGEN, ONTERECHT)).toEqual([]);
  });
});

/**
 * Controle op de controle, met een verzonnen applicatie van een paar regels.
 * Zonder dit zou een kapotte lezer de tests hierboven altijd groen maken.
 */
describe('de contracttest herkent fouten in een verzonnen applicatie', () => {
  const BACKEND = {
    'index.ts': `
      import boekenRoutes from './routes/boeken';
      import oefenRoutes from './routes/oefenen';
      app.use('/api/boeken', boekenRoutes);
      app.use('/api/oefenen', optionalAuth, requireModule('oefenen'), oefenRoutes);`,
    'routes/boeken.ts': `
      const BEHEER = ['admin', 'board'];
      const router = Router();
      router.get('/', authenticateToken, lijst);
      router.get('/beheer', authenticateToken, requireRole(...BEHEER), beheer);
      router.get('/:id', authenticateToken, een);
      router.get('/te-laat', authenticateToken, teLaat);
      router.post('/:id/uitlenen', authenticateToken, uitlenen);
      export default router;`,
    'routes/oefenen.ts': `
      const router = Router();
      router.use(authenticateToken);
      router.get('/stand', stand);
      export default router;`,
  };

  const FRONTEND = {
    'api/client.ts': `export const api = axios.create({}); export default api;`,
    'utils/constants.ts': `export const ROLES = { ADMIN: 'admin', BOARD: 'board', MEMBER: 'member' } as const;`,
    'utils/modules.ts': `
      const MODULE_BY_PATH: Record<string, string> = { '/oefenen': 'oefenen' };
      export function isLocationHidden(pathname: string, enabled: string[]): boolean {
        return Object.entries(MODULE_BY_PATH).some(
          ([path, key]) => (pathname === path || pathname.startsWith(\`\${path}/\`)) && !enabled.includes(key),
        );
      }`,
    'api/boeken.ts': `
      import api from './client';
      export const getBoeken = () => api.get('/boeken');
      export const getBeheer = async () => { const { data } = await api.get('/boeken/beheer'); return data; };
      export const getStand = () => api.get('/oefenen/stand');`,
  };

  function lees(map: string, bestanden: Record<string, string>): Broncode {
    const bron = new Broncode(map);
    for (const [pad, tekst] of Object.entries(bestanden)) bron.ontleed(join(map, pad), tekst);
    return bron;
  }

  const backend = () => new Backendroutes(lees('/verzonnen/backend', BACKEND));

  function paden(code: string) {
    const bron = lees('/verzonnen/frontend', { ...FRONTEND, 'api/proef.ts': `import api from './client';\n${code}` });
    return vergelijkPaden(new Apiaanroepen(bron, [join(bron.map, 'api/proef.ts')]), backend());
  }

  /** De botsingen van één pagina op '/proef' (of een ander pad) die iedereen ziet. */
  function botsingen(code: string, pad = 'proef', roles = '') {
    const bestanden = {
      ...FRONTEND,
      'pages/Proef.tsx': `
        import { useState, useEffect } from 'react';
        import { useQuery } from '@tanstack/react-query';
        import { getBoeken, getBeheer, getStand } from '../api/boeken';
        import { ROLES } from '../utils/constants';
        ${code}`,
      'App.tsx': `
        import { ROLES } from './utils/constants';
        const Proef = lazy(() => import('./pages/Proef'));
        const App = () => (
          <Routes>
            <Route path="/" element={<PrivateRoute><Schild /></PrivateRoute>}>
              <Route path="${pad}" element={<PrivateRoute ${roles}><Proef /></PrivateRoute>} />
            </Route>
          </Routes>
        );`,
    };
    const bron = lees('/verzonnen/frontend', bestanden);
    const api = new Apiaanroepen(
      bron,
      Object.keys(bestanden).map((naam) => join(bron.map, naam)),
    );
    return zoekBotsingen(bron, api, backend(), leesPaginas(bron, api).paginas).botsingen.map(
      (b) => `${b.zeker ? 'zeker' : 'mogelijk'} ${b.sleutel}`,
    );
  }

  it('meldt een pad dat niet bestaat en een methode die niet bestaat', () => {
    const { ontbreekt } = paden(`
      export const a = (id: string) => api.get(\`/boeken/\${id}/bestaat-niet\`);
      export const b = (id: string) => api.put(\`/boeken/\${id}\`, {});
      export const goed = (id: string) => api.post(\`/boeken/\${id}/uitlenen\`);
    `);

    expect([...ontbreekt.keys()]).toEqual([
      'api/proef.ts: GET /api/boeken/{id}/bestaat-niet',
      'api/proef.ts: PUT /api/boeken/{id}',
    ]);
  });

  it('meldt een pad dat door een eerder geregistreerde /:id wordt opgevangen', () => {
    const { ontbreekt } = paden(`
      export const a = () => api.get('/boeken/te-laat');
      export const goed = () => api.get('/boeken/beheer');
    `);

    expect([...ontbreekt]).toEqual([
      [
        'api/proef.ts: GET /api/boeken/te-laat',
        'api/proef.ts:3: "te-laat" wordt opgevangen door GET /api/boeken/:id (routes/boeken.ts:6)',
      ],
    ]);
  });

  it('rekent paden uit die uit stukken bestaan', () => {
    const { ontbreekt, onbepaald } = paden(`
      export const metQuery = (zoek?: string) => {
        const query = zoek ? \`?zoek=\${zoek}\` : '';
        return api.get(\`/boeken\${query}\`);
      };
      export const keuze = (soort: 'beheer' | 'weg') => api.get('/boeken/' + soort + '/uitlenen');
      export const los = () => fetch('/api/weg', { method: 'POST' });
    `);

    expect(onbepaald.size).toBe(0);
    expect([...ontbreekt.keys()]).toEqual([
      'api/proef.ts: GET /api/boeken/beheer/uitlenen',
      'api/proef.ts: GET /api/boeken/weg/uitlenen',
      'api/proef.ts: POST /api/weg',
    ]);
  });

  it('telt een aanroep die niet te bepalen is in plaats van hem over te slaan', () => {
    const { onbepaald } = paden(`
      export const a = (staart: string) => api.get(\`/boeken\${staart}\`);
      export const b = [api];
    `);

    expect([...onbepaald.keys()]).toEqual(['api/proef.ts: `/boeken${staart}`', 'api/proef.ts: [api]']);
  });

  it('meldt per rol een verzoek bij het laden dat die rol niet mag', () => {
    expect(
      botsingen(`
        function useBeheer() { return useQuery({ queryKey: ['b'], queryFn: getBeheer }); }
        export default function Proef() { const { data } = useBeheer(); return <p>{data}</p>; }
      `),
    ).toEqual(['zeker /proef: 403 voor member op GET /api/boeken/beheer door useBeheer']);
  });

  it('kijkt alleen naar de rollen die de pagina zien', () => {
    const pagina = `export default function Proef() { useEffect(() => { void getBeheer(); }, []); return null; }`;

    expect(botsingen(pagina, 'proef', 'roles={[ROLES.ADMIN, ROLES.BOARD]}')).toEqual([]);
    expect(botsingen(pagina, 'proef', 'roles={[ROLES.ADMIN, ROLES.MEMBER]}')).toHaveLength(1);
  });

  it('zwijgt bij een rolvoorwaarde, ook als die via een eigenschap wordt doorgegeven', () => {
    expect(
      botsingen(`
        function Lijst({ mag }: { mag: boolean }) {
          useQuery({ queryKey: ['b'], queryFn: getBeheer, enabled: mag });
          return null;
        }
        function Vak() { useQuery({ queryKey: ['c'], queryFn: getBeheer }); return null; }
        export default function Proef() {
          const { user } = useAuth();
          const beheer = user?.role === ROLES.ADMIN || user?.role === ROLES.BOARD;
          return <div><Lijst mag={beheer} />{beheer && <Vak />}</div>;
        }
      `),
    ).toEqual([]);
  });

  it('zwijgt over wat pas na een klik laadt en meldt wat van gegevens afhangt als mogelijk', () => {
    const pagina = (toestand: string) => `
      function Venster() { useQuery({ queryKey: ['b'], queryFn: getBeheer }); return null; }
      export default function Proef() {
        const [open, setOpen] = useState(false);
        ${toestand}
        return <div><button onClick={() => setOpen(true)} />{open && <Venster />}</div>;
      }`;

    expect(botsingen(pagina(''))).toEqual([]);
    expect(botsingen(pagina(`useEffect(() => { getBoeken().then((b) => setOpen(b.length > 0)); }, []);`))).toEqual([
      'mogelijk /proef: 403 voor member op GET /api/boeken/beheer door Venster',
    ]);
  });

  it('meldt een verzoek van een uitgezette module, tenzij pagina of voorwaarde dat afvangt', () => {
    const zonder = `export default function Proef() { useQuery({ queryKey: ['s'], queryFn: getStand }); return null; }`;
    const met = `export default function Proef() {
      const { isEnabled } = useModules();
      useQuery({ queryKey: ['s'], queryFn: getStand, enabled: isEnabled('oefenen') });
      return null;
    }`;

    expect(botsingen(zonder)).toEqual(['zeker /proef: 404 zonder module oefenen op GET /api/oefenen/stand door Proef']);
    expect(botsingen(zonder, 'oefenen')).toEqual([]);
    expect(botsingen(met)).toEqual([]);
  });
});
