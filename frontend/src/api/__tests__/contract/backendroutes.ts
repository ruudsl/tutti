/**
 * De echte routetabel van de backend, gelezen uit backend/src/index.ts en alle
 * routers die daar aan hangen.
 *
 * Anders dan `serverroutes.ts` hiernaast (paden van één routerbestand) staat
 * hier alles op volgorde van registratie, met wat er vóór een route zit:
 * `requireModule` bij de mount, `router.use(requireRole(...))` bovenaan een
 * router, en de middleware van de route zelf. Express loopt die lijst van
 * boven naar beneden af, en `zoekRoute` doet dat ook. Zo valt een `/:id` op
 * die een specifieker pad opvangt dat er pas onder staat.
 *
 * Er wordt niets ingeladen, alleen gelezen. Rolcontroles in het lichaam van
 * een handler (`if (req.user.role !== 'admin') return 403`) staan daarom niet
 * in deze tabel.
 */

import { join } from 'node:path';
import type ts from 'typescript';
import { tsc } from './compiler';
import { Broncode, doorloop, isFunctie, kaal } from './bron';

/** Eén voorwaarde waar een verzoek langs moet. */
export type Wacht =
  | { soort: 'rol'; rollen: string[] }
  | { soort: 'module'; module: string }
  | { soort: 'superbeheerder' }
  | { soort: 'ingelogd' };

interface Laag {
  /** null voor `use`: die geldt voor elke methode en voor alles onder het pad. */
  methode: string | null;
  patronen: string[][];
  wachten: Wacht[];
  plek: string;
}

/** Een segment uit een aanroep: vaste tekst, of een waarde die pas bij het draaien bekend is. */
export type Segment = { vast: string; uitKeuze?: boolean } | { variabel: string };

export interface Treffer {
  /** 'GET /api/users/:id' */
  route: string;
  plek: string;
  wachten: Wacht[];
  /** Vaste tekst uit de aanroep die in een `:naam` belandt, bijvoorbeeld 'bezetting' in '/users/:id'. */
  opgevangen: string[];
}

const METHODES = new Set(['get', 'post', 'put', 'patch', 'delete', 'all']);
const WACHTFUNCTIES = new Set(['requireRole', 'requireMinRole', 'requireModule', 'requireSectionLeader']);
/** De rangorde uit requireMinRole in backend/src/middleware/auth.ts. */
const RANGORDE = ['member', 'section_leader', 'conductor', 'music_committee', 'admin'];

const inSegmenten = (pad: string): string[] => pad.split('/').filter((deel) => deel !== '');

export class Backendroutes {
  readonly lagen: Laag[] = [];
  /** Wachten in de routerbestanden die niet aan een route gekoppeld konden worden. */
  readonly losseWachten: string[] = [];
  private readonly gebruikt = new Set<ts.Node>();
  private readonly gezocht = new Map<string, Treffer | null>();

  constructor(private readonly bron: Broncode) {
    const index = bron.lees(join(bron.map, 'index.ts'));
    const bestanden = new Set<ts.SourceFile>([index]);
    this.leesRouter(index, 'app', [], bestanden);

    for (const bestand of bestanden) {
      // Alleen zoeken als de tekst er meer noemt dan er aan een route hangen.
      const genoemd = bestand.text.match(/\brequire(Role|MinRole|Module|SectionLeader)\(/g)?.length ?? 0;
      if (genoemd === [...this.gebruikt].filter((node) => node.getSourceFile() === bestand).length) continue;
      doorloop(bestand, (node) => {
        const naam = tsc.isCallExpression(node) && tsc.isIdentifier(node.expression) ? node.expression.text : null;
        if (naam && WACHTFUNCTIES.has(naam) && !this.gebruikt.has(node)) this.losseWachten.push(bron.plek(node));
      });
    }
  }

  get aantalRoutes(): number {
    return this.lagen.filter((laag) => laag.methode !== null).length;
  }

  private leesRouter(bestand: ts.SourceFile, router: string, voorvoegsel: string[], bestanden: Set<ts.SourceFile>) {
    bestanden.add(bestand);
    const lees = (node: ts.Node) => {
      // Niet in functies: startServer() en handlers registreren geen routes.
      if (isFunctie(node)) return;
      if (
        tsc.isCallExpression(node) &&
        tsc.isPropertyAccessExpression(node.expression) &&
        tsc.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === router
      ) {
        this.leesRegistratie(node, node.expression.name.text, voorvoegsel, bestanden);
        return;
      }
      tsc.forEachChild(node, lees);
    };
    lees(bestand);
  }

  private leesRegistratie(
    aanroep: ts.CallExpression,
    methode: string,
    voorvoegsel: string[],
    bestanden: Set<ts.SourceFile>,
  ) {
    if (methode !== 'use' && !METHODES.has(methode)) return;
    const argumenten = [...aanroep.arguments];
    const paden = argumenten.length > 0 ? this.teksten(argumenten[0]) : null;
    if (paden) argumenten.shift();
    // app.set/app.get('trust proxy') heeft maar één argument en is geen route.
    if (argumenten.length === 0) return;
    if (!paden && methode !== 'use') {
      throw new Error(`Pad van een route is niet te lezen: ${this.bron.plek(aanroep)}`);
    }

    const patronen = (paden ?? ['/']).map((pad) => [...voorvoegsel, ...inSegmenten(pad)]);
    const wachten = argumenten.flatMap((argument) => this.wachtenVan(argument));
    const plek = this.bron.plek(aanroep);

    if (methode !== 'use') {
      this.lagen.push({ methode, patronen, wachten, plek });
      return;
    }
    if (wachten.length > 0) this.lagen.push({ methode: null, patronen, wachten, plek });
    for (const argument of argumenten) {
      const router = this.routerVan(argument);
      if (!router) continue;
      if (patronen.length !== 1) throw new Error(`Router op meer dan één pad: ${plek}`);
      this.leesRouter(router.bestand, router.naam, patronen[0], bestanden);
    }
  }

  /** `usersRoutes` in index.ts -> het bestand en de variabele waar `Router()` in zit. */
  private routerVan(argument: ts.Expression): { bestand: ts.SourceFile; naam: string } | null {
    if (!tsc.isIdentifier(argument)) return null;
    const declaratie = this.bron.zoekDeclaratie(argument);
    const echt = declaratie && this.bron.volgDeclaratie(declaratie);
    if (!echt || !tsc.isVariableDeclaration(echt) || !echt.initializer || !tsc.isIdentifier(echt.name)) return null;
    const waarde = kaal(echt.initializer);
    if (!tsc.isCallExpression(waarde) || !/(^|\.)Router$/.test(waarde.expression.getText())) return null;
    return { bestand: echt.getSourceFile(), naam: echt.name.text };
  }

  /** Eén tekst of een lijst teksten, ook via een constante; anders null. */
  private teksten(node: ts.Expression): string[] | null {
    const binnen = kaal(node);
    if (tsc.isStringLiteralLike(binnen)) return [binnen.text];
    if (tsc.isArrayLiteralExpression(binnen)) {
      const delen = binnen.elements.map((e) => this.teksten(tsc.isSpreadElement(e) ? e.expression : e));
      return delen.every((d) => d !== null) ? delen.flat() : null;
    }
    if (tsc.isIdentifier(binnen)) {
      const waarde = this.waardeVan(binnen);
      return waarde ? this.teksten(waarde) : null;
    }
    return null;
  }

  private waardeVan(id: ts.Identifier): ts.Expression | null {
    const declaratie = this.bron.zoekDeclaratie(id);
    const echt = declaratie && this.bron.volgDeclaratie(declaratie);
    if (!echt) return null;
    if (tsc.isVariableDeclaration(echt)) return echt.initializer ?? null;
    return tsc.isExpression(echt) ? echt : null;
  }

  private wachtenVan(node: ts.Expression): Wacht[] {
    const binnen = kaal(tsc.isSpreadElement(node) ? node.expression : node);
    if (tsc.isArrayLiteralExpression(binnen)) return binnen.elements.flatMap((e) => this.wachtenVan(e));
    if (tsc.isIdentifier(binnen)) {
      if (binnen.text === 'requireSuperAdmin') return [{ soort: 'superbeheerder' }];
      if (binnen.text.startsWith('authenticateToken')) return [{ soort: 'ingelogd' }];
      const waarde = this.waardeVan(binnen);
      // Alleen `const magBeheren = requireRole(...)` en lijsten van middleware;
      // een router of een handler heeft geen wachten van zichzelf.
      return waarde && (tsc.isCallExpression(kaal(waarde)) || tsc.isArrayLiteralExpression(kaal(waarde)))
        ? this.wachtenVan(waarde)
        : [];
    }
    if (!tsc.isCallExpression(binnen) || !tsc.isIdentifier(binnen.expression)) return [];

    const naam = binnen.expression.text;
    if (!WACHTFUNCTIES.has(naam)) return [];
    this.gebruikt.add(binnen);
    if (naam === 'requireSectionLeader') {
      return [{ soort: 'rol', rollen: ['admin', 'music_committee', 'conductor', 'section_leader'] }];
    }
    const waarden = binnen.arguments.flatMap((a) => {
      const teksten = this.teksten(tsc.isSpreadElement(a) ? a.expression : a);
      if (!teksten) throw new Error(`Argument van ${naam} is niet te lezen: ${this.bron.plek(a)}`);
      return teksten;
    });
    if (naam === 'requireModule') return [{ soort: 'module', module: waarden[0] }];
    if (naam === 'requireMinRole') return [{ soort: 'rol', rollen: RANGORDE.slice(RANGORDE.indexOf(waarden[0])) }];
    return [{ soort: 'rol', rollen: waarden }];
  }

  /**
   * De route die Express voor dit verzoek kiest: de eerste die past, met alle
   * wachten waar het verzoek onderweg langs komt. null is een 404.
   */
  zoekRoute(methode: string, segmenten: Segment[]): Treffer | null {
    const sleutel = `${methode} ${JSON.stringify(segmenten)}`;
    let treffer = this.gezocht.get(sleutel);
    if (treffer === undefined) {
      treffer = this.loopLagenAf(methode, segmenten);
      this.gezocht.set(sleutel, treffer);
    }
    return treffer;
  }

  private loopLagenAf(methode: string, segmenten: Segment[]): Treffer | null {
    const wachten: Wacht[] = [];
    for (const laag of this.lagen) {
      const isUse = laag.methode === null;
      if (!isUse && laag.methode !== methode && laag.methode !== 'all') continue;
      for (const patroon of laag.patronen) {
        const opgevangen = past(segmenten, patroon, isUse);
        if (!opgevangen) continue;
        wachten.push(...laag.wachten);
        if (isUse) break;
        return { route: `${methode.toUpperCase()} /${patroon.join('/')}`, plek: laag.plek, wachten, opgevangen };
      }
    }
    return null;
  }
}

/** null als het niet past; anders de vaste teksten die in een `:naam` belanden. */
function past(segmenten: Segment[], patroon: string[], alleenBegin: boolean): string[] | null {
  if (alleenBegin ? segmenten.length < patroon.length : segmenten.length !== patroon.length) return null;
  const opgevangen: string[] = [];
  for (let i = 0; i < patroon.length; i++) {
    const segment = segmenten[i];
    if (patroon[i].startsWith(':')) {
      // Een waarde uit een keuzelijst (`type: 'concert' | 'rehearsal'`) hoort
      // in een parameter; een letterlijk getypt woord meestal niet.
      if ('vast' in segment && !segment.uitKeuze) opgevangen.push(segment.vast);
    } else if (!('vast' in segment) || segment.vast !== patroon[i]) {
      return null;
    }
  }
  return opgevangen;
}
