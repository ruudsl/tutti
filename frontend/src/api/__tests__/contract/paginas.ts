/**
 * De pagina's uit App.tsx met de rollen die ze zien, en de botsingen tussen
 * wat zo'n pagina bij het laden ophaalt en wat de backend die rol toestaat.
 */

import { join } from 'node:path';
import type ts from 'typescript';
import { tsc } from './compiler';
import { Broncode, doorloop } from './bron';
import { Apiaanroepen } from './apiaanroepen';
import type { Backendroutes, Wacht } from './backendroutes';
import { Paginalading, type Lading } from './paginalading';

export interface Pagina {
  /** '/concerts/:concertId/stage' */
  pad: string;
  element: ts.Node;
  /** De rollen die de pagina zien; [null] voor een pagina zonder inloggen. */
  rollen: (string | null)[];
}

export interface Botsing {
  /** Vaste sleutel voor de uitzonderingslijst: pagina, reden, verzoek en wie het doet. */
  sleutel: string;
  /** Onwaar als er onderweg een voorwaarde op gegevens zit. */
  zeker: boolean;
  uitleg: string;
}

export function leesPaginas(bron: Broncode, api: Apiaanroepen): { paginas: Pagina[]; alleRollen: string[] } {
  const hulp = new Paginalading(bron, api, { rol: null, moduleUit: null });
  const alleRollen = leesRollen(bron);
  const paginas: Pagina[] = [];

  const lees = (node: ts.Node, ouderpad: string | null) => {
    const kop = tsc.isJsxElement(node) ? node.openingElement : tsc.isJsxSelfClosingElement(node) ? node : null;
    if (!kop || kop.tagName.getText() !== 'Route') {
      tsc.forEachChild(node, (kind) => lees(kind, ouderpad));
      return;
    }
    const pad = tekstVan(kop, 'path') ?? '';
    const volledig = pad.startsWith('/') ? pad : `${ouderpad === '/' ? '' : (ouderpad ?? '')}/${pad}`;
    const element = attribuut(kop, 'element');
    // Een pagina binnen "/" is ingelogd, ook zonder eigen PrivateRoute.
    let rollen: (string | null)[] = ouderpad === null ? [null] : alleRollen;
    if (element) {
      let inhoud: ts.Node = element;
      doorloop(element, (n) => {
        if (!tsc.isJsxElement(n) || n.openingElement.tagName.getText() !== 'PrivateRoute') return;
        const lijst = attribuut(n.openingElement, 'roles');
        const teksten = lijst ? hulp.teksten(lijst) : alleRollen;
        if (!teksten) throw new Error(`Rollen zijn niet te lezen: ${bron.plek(n)}`);
        rollen = teksten;
        // De poort zelf (rol, module) is hiermee verwerkt; het gaat om wat erachter zit.
        inhoud = n.children.find((kind) => !tsc.isJsxText(kind)) ?? inhoud;
      });
      // Het schild om alle pagina's heen (Layout) telt als eigen pagina.
      paginas.push({ pad: tsc.isJsxElement(node) && pad === '/' ? '(schild)' : volledig, element: inhoud, rollen });
    }
    if (tsc.isJsxElement(node)) node.children.forEach((kind) => lees(kind, volledig));
  };
  lees(bron.lees(join(bron.map, 'App.tsx')), null);
  return { paginas, alleRollen };
}

function leesRollen(bron: Broncode): string[] {
  const rollen: string[] = [];
  const declaratie = bron.zoekExport(join(bron.map, 'utils', 'constants.ts'), 'ROLES');
  if (declaratie) {
    doorloop(declaratie, (n) => {
      if (tsc.isPropertyAssignment(n) && tsc.isStringLiteral(n.initializer)) rollen.push(n.initializer.text);
    });
  }
  return rollen;
}

function attribuut(kop: ts.JsxOpeningElement | ts.JsxSelfClosingElement, naam: string): ts.Expression | null {
  for (const deel of kop.attributes.properties) {
    if (!tsc.isJsxAttribute(deel) || deel.name.getText() !== naam) continue;
    const { initializer } = deel;
    if (initializer && tsc.isJsxExpression(initializer)) return initializer.expression ?? null;
    return initializer && tsc.isStringLiteral(initializer) ? initializer : null;
  }
  return null;
}

function tekstVan(kop: ts.JsxOpeningElement | ts.JsxSelfClosingElement, naam: string): string | null {
  const waarde = attribuut(kop, naam);
  return waarde && tsc.isStringLiteral(waarde) ? waarde.text : null;
}

function weigert(wacht: Wacht, rol: string | null, moduleUit: string | null): string | null {
  switch (wacht.soort) {
    case 'ingelogd':
      return rol === null ? '401 zonder inloggen' : null;
    case 'rol':
      if (rol === null) return '401 zonder inloggen';
      return wacht.rollen.includes(rol) ? null : `403 voor ${rol}`;
    case 'superbeheerder':
      return '403 voor wie geen superbeheerder is';
    case 'module':
      return wacht.module === moduleUit ? `404 zonder module ${moduleUit}` : null;
  }
}

interface Ronde {
  lading: Paginalading;
  verzoeken: Lading[];
}

/** Alle verzoeken die een pagina bij het laden doet en die de backend weigert. */
export function zoekBotsingen(
  bron: Broncode,
  api: Apiaanroepen,
  backend: Backendroutes,
  paginas: Pagina[],
): { botsingen: Botsing[]; nagelopen: number } {
  const botsingen = new Map<string, Botsing>();
  /** Verschillende verzoeken die bij het laden van een pagina zijn gezien. */
  const nagelopen = new Set<ts.Node>();

  for (const pagina of paginas) {
    // De meeste pagina's kijken niet naar de rol of naar een module; dan is
    // één keer nalopen genoeg voor allemaal.
    let zonderRol: Ronde | null = null;
    const loopNa = (rol: string | null, moduleUit: string | null): Ronde => {
      const lading = new Paginalading(bron, api, { rol, moduleUit, pad: pagina.pad });
      return { lading, verzoeken: lading.laad(pagina.element) };
    };

    for (const rol of pagina.rollen) {
      const basis: Ronde = zonderRol ?? loopNa(rol, null);
      if (!basis.lading.rolGelezen) zonderRol = basis;

      const modules = new Set<string>();
      const vergelijk = (ladingen: Lading[], moduleUit: string | null) => {
        for (const { aanroep, zeker, weg, via } of ladingen) {
          nagelopen.add(aanroep.node);
          const treffers = aanroep.varianten.map((v) => backend.zoekRoute(aanroep.methode, v));
          treffers.forEach((t) => t?.wachten.forEach((w) => w.soort === 'module' && modules.add(w.module)));
          // Bij meer mogelijke paden telt het pas als ze allemaal dicht zitten.
          const redenen = treffers.map(
            (t) => t?.wachten.map((w) => weigert(w, rol, moduleUit)).find((reden) => reden !== null) ?? null,
          );
          const [reden] = redenen;
          if (!reden || redenen.includes(null)) continue;
          // Wat de rol toch al niet mag, is in de ronde met alle modules gemeld.
          if (moduleUit !== null && !reden.startsWith('404')) continue;
          const sleutel = `${pagina.pad}: ${reden} op ${treffers[0]?.route} door ${via}`;
          const eerder = botsingen.get(sleutel);
          if (eerder && (eerder.zeker || !zeker)) continue;
          const uitleg = `${aanroep.plek}, via ${weg.join(' > ')}; route in ${treffers[0]?.plek}`;
          botsingen.set(sleutel, { sleutel, zeker, uitleg });
        }
      };
      vergelijk(basis.verzoeken, null);
      if (rol === null) continue;

      for (const module of modules) {
        if (isVerborgen(bron, pagina.pad, module)) continue;
        const uit = basis.lading.modulesGelezen.has(module) ? loopNa(rol, module) : basis;
        vergelijk(uit.verzoeken, module);
      }
    }
  }
  return {
    botsingen: [...botsingen.values()].sort((a, b) => a.sleutel.localeCompare(b.sleutel)),
    nagelopen: nagelopen.size,
  };
}

type IsLocationHidden = (pad: string, aan: { includes(sleutel: string): boolean }) => boolean;
const zichtbaarheid = new WeakMap<Broncode, IsLocationHidden>();

/**
 * Haalt PrivateRoute deze pagina weg als de module uit staat?
 *
 * utils/modules.ts heeft geen imports en wordt daarom echt uitgevoerd in plaats
 * van nagerekend. Niet met een gewone import: de test moet ook op een andere
 * versie van de broncode kunnen draaien (CONTRACT_WORTEL).
 */
function isVerborgen(bron: Broncode, pad: string, moduleUit: string): boolean {
  let functie = zichtbaarheid.get(bron);
  if (!functie) {
    const { outputText } = tsc.transpileModule(bron.lees(join(bron.map, 'utils/modules.ts')).text, {
      compilerOptions: { module: tsc.ModuleKind.CommonJS, target: tsc.ScriptTarget.ES2022 },
    });
    const exports: { isLocationHidden?: IsLocationHidden } = {};
    new Function('exports', outputText)(exports);
    if (!exports.isLocationHidden) throw new Error('utils/modules.ts heeft geen isLocationHidden');
    functie = exports.isLocationHidden;
    zichtbaarheid.set(bron, functie);
  }
  return functie(pad, { includes: (sleutel) => sleutel !== moduleUit });
}
