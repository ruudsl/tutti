/**
 * Welke verzoeken doet een pagina bij het laden, gezien door één rol?
 *
 * Dit loopt de code van een component na zoals React dat bij de eerste weergave
 * doet: hooks worden gevolgd, `useEffect` en `useQuery` uitgevoerd, onderdelen
 * die getekend worden betreden. Wat pas na een klik gebeurt (een onClick, een
 * mutatie, een venster dat nog dicht is) wordt niet betreden.
 *
 * Voorwaarden worden uitgerekend voor de rol en de modules in kwestie:
 * `enabled: user?.role === ROLES.ADMIN` is voor een lid onwaar, en
 * `isEnabled('practice')` is onwaar als die module uit staat. Een voorwaarde
 * die van gegevens afhangt is `ONBEKEND`; wat daarachter zit telt mee als
 * niet zeker.
 *
 * Een toestand (`useState`) heeft zijn beginwaarde, tenzij het laden zelf hem
 * verandert. Dat vraagt twee rondes: de eerste kijkt welke toestanden bij het
 * laden worden gezet, de tweede rekent met de rest als vast.
 */

import type ts from 'typescript';
import { tsc } from './compiler';
import { Broncode, doorloop, eigenschapsnaam, isFunctie, kaal, type Declaratie, type Functie } from './bron';
import type { Aanroep, Apiaanroepen } from './apiaanroepen';

export interface Situatie {
  /** null: niet ingelogd. */
  rol: string | null;
  /** De ene module die uit staat; de rest staat aan. */
  moduleUit: string | null;
  /** Het pad van de route, voor `useParams`: wat daar in staat, is er altijd. */
  pad?: string;
}

export interface Lading {
  aanroep: Aanroep;
  /** Geen enkele voorwaarde onderweg die van gegevens afhangt. */
  zeker: boolean;
  /** De functies waar het verzoek doorheen kwam, van pagina naar api-functie. */
  weg: string[];
  /** Het onderdeel of de hook die de api-functie aanroept. */
  via: string;
}

type Waarde =
  | { k: 'vast'; v: string | number | boolean | null | undefined }
  | { k: 'lijst'; delen: Waarde[] }
  | { k: 'object'; velden: Map<string, Waarde>; open: boolean }
  | { k: 'functie'; node: Functie; omgeving: Omgeving }
  | { k: 'jsx'; nodes: readonly ts.Node[]; omgeving: Omgeving }
  | { k: 'zetter'; staat: ts.Node; begin: Waarde }
  | { k: 'gebruiker' }
  | { k: 'modules' }
  | { k: 'isEnabled' }
  | { k: 'bestand'; pad: string }
  | { k: 'onbekend' };

const ONBEKEND: Waarde = { k: 'onbekend' };
const vast = (v: string | number | boolean | null | undefined): Waarde => ({ k: 'vast', v });
const NIETS = vast(undefined);
const object = (velden: Record<string, Waarde>, open = false): Waarde => ({
  k: 'object',
  velden: new Map(Object.entries(velden)),
  open,
});

/** De aanroep van een functie, met de waarden van zijn parameters en constanten. */
class Omgeving {
  /** Per declaratie en per al uitgerekende expressie. */
  readonly waarden = new Map<ts.Node, Waarde>();
  constructor(
    readonly functie: ts.Node | null,
    readonly ouder: Omgeving | null,
  ) {}
}

const wortels = new WeakMap<Broncode, Omgeving>();

const HAALT_OP = new Set([
  'useQuery',
  'useInfiniteQuery',
  'useSuspenseQuery',
  'prefetchQuery',
  'fetchQuery',
  'ensureQueryData',
]);
const DIRECT = new Set([
  'useEffect',
  'useLayoutEffect',
  'useMemo',
  'setTimeout',
  'setInterval',
  'queueMicrotask',
  'startTransition',
]);
const NOOIT = new Set(['useMutation', 'useCallback', 'useRef', 'useImperativeHandle', 'addEventListener']);
const PER_DEEL = new Set(['map', 'forEach', 'flatMap', 'filter', 'some', 'every', 'find', 'reduce', 'sort']);
const MAX_DIEPTE = 60;
/** `if (isLoading) return <Skelet />`: na het laden komt de rest gewoon in beeld. */
const LAADT = /loading|pending|fetching|laadt|error|fout/i;

const isJsx = (node: ts.Node): boolean =>
  tsc.isJsxElement(node) || tsc.isJsxSelfClosingElement(node) || tsc.isJsxFragment(node);

/** Staat deze naam op een plek waar React hem tekent, zoals `{children}` of `return inhoud`? */
function komtInBeeld(node: ts.Node): boolean {
  const { parent } = node;
  return (
    tsc.isJsxExpression(parent) ||
    tsc.isReturnStatement(parent) ||
    tsc.isConditionalExpression(parent) ||
    tsc.isBinaryExpression(parent) ||
    tsc.isParenthesizedExpression(parent) ||
    tsc.isArrowFunction(parent)
  );
}

function omhullendeFunctie(node: ts.Node): ts.Node | null {
  let plek: ts.Node | undefined = node.parent;
  while (plek && !isFunctie(plek) && !tsc.isMethodDeclaration(plek)) plek = plek.parent;
  return plek ?? null;
}

export class Paginalading {
  /** Constanten op bestandsniveau; die hangen niet van rol of module af. */
  private readonly wortel: Omgeving;
  private gezet: Set<ts.Node> | null = null;
  private nieuwGezet = new Set<ts.Node>();
  /** Per aanroep en per onderdeel dat hem doet: het ene vak kan een voorwaarde hebben en het andere niet. */
  private ladingen = new Map<string, Lading>();
  private readonly stapel: Functie[] = [];
  private readonly rekenstapel = new Set<Functie>();
  private rekendiepte = 0;
  /** Is de rol onderweg gelezen? Zo niet, dan laadt elke rol hetzelfde. */
  rolGelezen = false;
  /** De modules waar de code naar vroeg; zonder vraag maakt uitzetten niets uit. */
  readonly modulesGelezen = new Set<unknown>();

  constructor(
    private readonly bron: Broncode,
    private readonly api: Apiaanroepen,
    private readonly situatie: Situatie,
  ) {
    this.wortel = wortels.get(bron) ?? new Omgeving(null, null);
    wortels.set(bron, this.wortel);
  }

  /** De verzoeken die dit onderdeel doet zodra het in beeld komt. */
  laad(element: ts.Node): Lading[] {
    this.gezet = null;
    for (let ronde = 0; ronde < 2; ronde++) {
      this.nieuwGezet = new Set();
      this.ladingen = new Map();
      this.doe(element, this.wortel, true);
      this.gezet = this.nieuwGezet;
    }
    return [...this.ladingen.values()];
  }

  /** De tekst(en) van een constante of literal; null als ze niet vast liggen. */
  teksten(node: ts.Expression): string[] | null {
    const waarde = this.waarde(node, this.wortel);
    if (waarde.k !== 'lijst') return null;
    const teksten = waarde.delen.map((d) => (d.k === 'vast' && typeof d.v === 'string' ? d.v : null));
    return teksten.every((t) => t !== null) ? teksten : null;
  }

  // --- Uitrekenen -----------------------------------------------------------

  /** true, false, of null als het van gegevens afhangt. */
  private waar(waarde: Waarde): boolean | null {
    if (waarde.k === 'onbekend') return null;
    return waarde.k === 'vast' ? Boolean(waarde.v) : true;
  }

  private omgevingVan(node: ts.Node, omgeving: Omgeving): Omgeving | null {
    const functie = omhullendeFunctie(node);
    let huidig: Omgeving | null = omgeving;
    while (huidig && huidig.functie !== functie) huidig = huidig.ouder;
    return huidig ?? (functie === null ? this.wortel : null);
  }

  private waarde(node: ts.Expression, omgeving: Omgeving): Waarde {
    if (this.rekendiepte > MAX_DIEPTE) return ONBEKEND;
    const binnen = kaal(node);
    const bekend = omgeving.waarden.get(binnen);
    if (bekend) return bekend;
    this.rekendiepte++;
    const uitkomst = this.waardeVan(binnen, omgeving);
    this.rekendiepte--;
    omgeving.waarden.set(binnen, uitkomst);
    return uitkomst;
  }

  private waardeVan(node: ts.Expression, omgeving: Omgeving): Waarde {
    const w = (n: ts.Expression) => this.waarde(n, omgeving);
    if (tsc.isStringLiteralLike(node)) return vast(node.text);
    if (tsc.isNumericLiteral(node)) return vast(Number(node.text));
    if (node.kind === tsc.SyntaxKind.TrueKeyword) return vast(true);
    if (node.kind === tsc.SyntaxKind.FalseKeyword) return vast(false);
    if (node.kind === tsc.SyntaxKind.NullKeyword) return vast(null);
    if (isFunctie(node)) return { k: 'functie', node, omgeving };
    if (isJsx(node)) return { k: 'jsx', nodes: [node], omgeving };
    if (tsc.isIdentifier(node)) return this.vanNaam(node, omgeving);
    if (tsc.isAwaitExpression(node)) return ONBEKEND;
    if (tsc.isTemplateExpression(node)) {
      let tekst = node.head.text;
      for (const deel of node.templateSpans) {
        const waarde = w(deel.expression);
        if (waarde.k !== 'vast') return ONBEKEND;
        tekst += String(waarde.v) + deel.literal.text;
      }
      return vast(tekst);
    }
    if (tsc.isPrefixUnaryExpression(node) && node.operator === tsc.SyntaxKind.ExclamationToken) {
      const oordeel = this.waar(w(node.operand));
      return oordeel === null ? ONBEKEND : vast(!oordeel);
    }
    if (tsc.isConditionalExpression(node)) {
      const oordeel = this.waar(w(node.condition));
      if (oordeel !== null) return w(oordeel ? node.whenTrue : node.whenFalse);
      return this.eensgezind([w(node.whenTrue), w(node.whenFalse)]);
    }
    if (tsc.isBinaryExpression(node)) return this.vanBinair(node, omgeving);
    if (tsc.isArrayLiteralExpression(node)) {
      const delen: Waarde[] = [];
      for (const element of node.elements) {
        const waarde = w(tsc.isSpreadElement(element) ? element.expression : element);
        if (!tsc.isSpreadElement(element)) delen.push(waarde);
        else if (waarde.k === 'lijst') delen.push(...waarde.delen);
        else return ONBEKEND;
      }
      return { k: 'lijst', delen };
    }
    if (tsc.isObjectLiteralExpression(node)) return this.vanObject(node, omgeving);
    if (tsc.isPropertyAccessExpression(node)) return this.lid(w(node.expression), node.name.text);
    if (tsc.isElementAccessExpression(node)) {
      const sleutel = w(node.argumentExpression);
      return sleutel.k === 'vast' ? this.lid(w(node.expression), String(sleutel.v)) : ONBEKEND;
    }
    if (tsc.isNewExpression(node) && node.expression.getText() === 'Set' && node.arguments?.length === 1) {
      return w(node.arguments[0]);
    }
    if (tsc.isCallExpression(node)) return this.vanAanroep(node, omgeving);
    return ONBEKEND;
  }

  private vanBinair(node: ts.BinaryExpression, omgeving: Omgeving): Waarde {
    const links = this.waarde(node.left, omgeving);
    const rechts = () => this.waarde(node.right, omgeving);
    const oordeel = this.waar(links);
    switch (node.operatorToken.kind) {
      case tsc.SyntaxKind.AmpersandAmpersandToken:
        if (oordeel !== null) return oordeel ? rechts() : links;
        return this.waar(rechts()) === false ? vast(false) : ONBEKEND;
      case tsc.SyntaxKind.BarBarToken:
        if (oordeel !== null) return oordeel ? links : rechts();
        return this.waar(rechts()) === true ? vast(true) : ONBEKEND;
      case tsc.SyntaxKind.QuestionQuestionToken:
        if (links.k === 'onbekend') return this.eensgezind([links, rechts()]);
        return links.k === 'vast' && (links.v === null || links.v === undefined) ? rechts() : links;
      case tsc.SyntaxKind.EqualsEqualsEqualsToken:
      case tsc.SyntaxKind.EqualsEqualsToken:
      case tsc.SyntaxKind.ExclamationEqualsEqualsToken:
      case tsc.SyntaxKind.ExclamationEqualsToken: {
        const r = rechts();
        if (links.k === 'onbekend' || r.k === 'onbekend') return ONBEKEND;
        const soort = node.operatorToken.kind;
        const los = soort === tsc.SyntaxKind.EqualsEqualsToken || soort === tsc.SyntaxKind.ExclamationEqualsToken;
        const plat = (x: Waarde) => (x.k !== 'vast' ? x : los && x.v === null ? undefined : x.v);
        const gelijk = plat(links) === plat(r);
        const omgekeerd =
          soort === tsc.SyntaxKind.ExclamationEqualsEqualsToken || soort === tsc.SyntaxKind.ExclamationEqualsToken;
        return vast(omgekeerd ? !gelijk : gelijk);
      }
      default:
        return ONBEKEND;
    }
  }

  /** Dezelfde uitkomst langs elke weg, of onbekend. */
  private eensgezind(waarden: Waarde[]): Waarde {
    const [eerste, ...rest] = waarden;
    if (!eerste) return NIETS;
    if (eerste.k === 'vast' && rest.every((r) => r.k === 'vast' && r.v === eerste.v)) return eerste;
    return rest.length === 0 ? eerste : ONBEKEND;
  }

  private vanObject(node: ts.ObjectLiteralExpression, omgeving: Omgeving): Waarde {
    const velden = new Map<string, Waarde>();
    let open = false;
    for (const deel of node.properties) {
      if (tsc.isSpreadAssignment(deel)) {
        const waarde = this.waarde(deel.expression, omgeving);
        if (waarde.k === 'object') {
          waarde.velden.forEach((v, naam) => velden.set(naam, v));
          open ||= waarde.open;
        } else if (waarde.k !== 'vast') open = true;
        continue;
      }
      const naam = eigenschapsnaam(deel.name);
      if (naam === null) {
        const berekend =
          deel.name && tsc.isComputedPropertyName(deel.name) ? this.waarde(deel.name.expression, omgeving) : ONBEKEND;
        if (berekend.k === 'vast' && tsc.isPropertyAssignment(deel)) {
          velden.set(String(berekend.v), this.waarde(deel.initializer, omgeving));
        } else open = true;
      } else if (tsc.isPropertyAssignment(deel)) velden.set(naam, this.waarde(deel.initializer, omgeving));
      else if (tsc.isShorthandPropertyAssignment(deel)) velden.set(naam, this.waarde(deel.name, omgeving));
      else velden.set(naam, ONBEKEND);
    }
    return { k: 'object', velden, open };
  }

  private lid(van: Waarde, naam: string): Waarde {
    if (van.k === 'gebruiker') {
      if (naam === 'role') {
        this.rolGelezen = true;
        return vast(this.situatie.rol);
      }
      // Wie eerst een wachtwoord of tweestapsverificatie moet regelen, valt
      // buiten deze controle.
      return ['mustChangePassword', 'tweestapInstellenVerplicht'].includes(naam) ? vast(false) : ONBEKEND;
    }
    if (van.k === 'object') return van.velden.get(naam) ?? (van.open ? ONBEKEND : NIETS);
    if (van.k === 'lijst') {
      if (naam === 'length' || naam === 'size') return vast(van.delen.length);
      return /^\d+$/.test(naam) ? (van.delen[Number(naam)] ?? NIETS) : ONBEKEND;
    }
    if (van.k === 'vast' && (van.v === null || van.v === undefined)) return NIETS;
    if (van.k === 'bestand') return this.vanExport(van.pad, naam);
    return ONBEKEND;
  }

  private vanExport(pad: string, naam: string): Waarde {
    const gevonden = this.bron.zoekExport(pad, naam);
    if (!gevonden) return ONBEKEND;
    return this.vanGevonden(gevonden);
  }

  private vanGevonden(gevonden: Declaratie | ts.Expression): Waarde {
    if (tsc.isFunctionDeclaration(gevonden)) return { k: 'functie', node: gevonden, omgeving: this.wortel };
    if (tsc.isVariableDeclaration(gevonden)) return this.vanDeclaratie(gevonden, this.wortel);
    return tsc.isExpression(gevonden) ? this.waarde(gevonden, this.wortel) : ONBEKEND;
  }

  private vanNaam(id: ts.Identifier, omgeving: Omgeving): Waarde {
    if (id.text === 'undefined') return NIETS;
    const declaratie = this.bron.zoekDeclaratie(id);
    if (!declaratie) return ONBEKEND;
    const herkomst = this.bron.herkomst(declaratie);
    if (herkomst) {
      if (!herkomst.pad) return ONBEKEND;
      return herkomst.naam === '*' ? { k: 'bestand', pad: herkomst.pad } : this.vanExport(herkomst.pad, herkomst.naam);
    }
    const eigen = this.omgevingVan(declaratie, omgeving);
    return eigen ? this.vanDeclaratie(declaratie, eigen) : ONBEKEND;
  }

  private vanDeclaratie(declaratie: Declaratie, omgeving: Omgeving): Waarde {
    const bekend = omgeving.waarden.get(declaratie);
    if (bekend) return bekend;
    // Tegen een kringverwijzing; wordt hieronder vervangen.
    omgeving.waarden.set(declaratie, ONBEKEND);
    const uitkomst = this.berekenDeclaratie(declaratie, omgeving);
    omgeving.waarden.set(declaratie, uitkomst);
    return uitkomst;
  }

  private berekenDeclaratie(declaratie: Declaratie, omgeving: Omgeving): Waarde {
    if (tsc.isFunctionDeclaration(declaratie)) return { k: 'functie', node: declaratie, omgeving };
    if (tsc.isVariableDeclaration(declaratie)) {
      const isConst = tsc.getCombinedNodeFlags(declaratie) & tsc.NodeFlags.Const;
      return isConst && declaratie.initializer ? this.waarde(declaratie.initializer, omgeving) : ONBEKEND;
    }
    if (tsc.isBindingElement(declaratie)) {
      if (declaratie.dotDotDotToken) return ONBEKEND;
      const patroon = declaratie.parent;
      const houder = patroon.parent;
      const geheel = this.vanDeclaratie(houder, omgeving);
      const naam = tsc.isArrayBindingPattern(patroon)
        ? String(patroon.elements.indexOf(declaratie))
        : eigenschapsnaam(declaratie.propertyName ?? declaratie.name);
      const waarde = naam === null ? ONBEKEND : this.lid(geheel, naam);
      return waarde.k === 'vast' && waarde.v === undefined && declaratie.initializer
        ? this.waarde(declaratie.initializer, omgeving)
        : waarde;
    }
    return ONBEKEND;
  }

  private vanAanroep(node: ts.CallExpression, omgeving: Omgeving): Waarde {
    const { expression } = node;
    const argument = (i: number): Waarde => (node.arguments[i] ? this.waarde(node.arguments[i], omgeving) : NIETS);

    if (tsc.isIdentifier(expression)) {
      switch (expression.text) {
        case 'useAuth':
          return object({ user: this.situatie.rol === null ? vast(null) : { k: 'gebruiker' } }, true);
        case 'useModules':
          return object(
            {
              enabled: { k: 'modules' },
              isEnabled: { k: 'isEnabled' },
              loaded: vast(true),
              loading: vast(false),
            },
            true,
          );
        case 'useParams': {
          const namen = (this.situatie.pad ?? '').split('/').filter((deel) => deel.startsWith(':'));
          return object(Object.fromEntries(namen.map((naam) => [naam.slice(1), object({}, true)])));
        }
        case 'useLocation':
          return object({ pathname: this.situatie.pad ? vast(this.situatie.pad) : ONBEKEND }, true);
        case 'useIsSuperAdmin':
          // Een gewone beheerder; een superbeheerder mag alles wat hier telt.
          return object({ data: object({ isSuperAdmin: vast(false) }) }, true);
        case 'useState': {
          const inhoud = argument(0);
          const begin = inhoud.k === 'functie' ? this.roep(inhoud, []) : inhoud;
          const nu = this.gezet && !this.gezet.has(node) ? begin : ONBEKEND;
          return { k: 'lijst', delen: [nu, { k: 'zetter', staat: node, begin }] };
        }
        case 'useMemo': {
          const functie = argument(0);
          return functie.k === 'functie' ? this.roep(functie, []) : ONBEKEND;
        }
        case 'useCallback':
        case 'memo':
        case 'forwardRef':
          return argument(0);
        case 'Boolean': {
          const oordeel = this.waar(argument(0));
          return oordeel === null ? ONBEKEND : vast(oordeel);
        }
        case 'lazy':
        case 'lui':
          return this.vanLazy(node);
      }
      if (HAALT_OP.has(expression.text)) {
        const opties = argument(0);
        const uit = opties.k === 'object' && this.waar(this.lid(opties, 'enabled')) === false;
        const isGegeven = opties.k === 'object' && opties.velden.has('enabled');
        return uit && isGegeven ? object({ data: NIETS, isLoading: vast(false) }, true) : ONBEKEND;
      }
    }

    if (tsc.isPropertyAccessExpression(expression)) {
      const naam = expression.name.text;
      if (expression.expression.getText() === 'React' && ['memo', 'forwardRef', 'useCallback'].includes(naam)) {
        return argument(0);
      }
      if (expression.expression.getText() === 'Object') return this.vanObjectfunctie(naam, argument(0));
      const van = this.waarde(expression.expression, omgeving);
      if (van.k === 'modules' && naam === 'includes') return this.moduleAan(argument(0));
      if (van.k === 'vast' && typeof van.v === 'string') {
        const deel = argument(0);
        if (deel.k === 'vast' && typeof deel.v === 'string') {
          if (naam === 'startsWith') return vast(van.v.startsWith(deel.v));
          if (naam === 'includes') return vast(van.v.includes(deel.v));
        }
        return ONBEKEND;
      }
      if (van.k === 'lijst') return this.vanLijst(van.delen, naam, argument(0));
    }

    const functie = this.waarde(expression, omgeving);
    if (functie.k === 'isEnabled') return this.moduleAan(argument(0));
    return functie.k === 'functie'
      ? this.roep(
          functie,
          node.arguments.map((_, i) => argument(i)),
        )
      : ONBEKEND;
  }

  private moduleAan(module: Waarde): Waarde {
    if (module.k !== 'vast') return ONBEKEND;
    this.modulesGelezen.add(module.v);
    return vast(module.v !== this.situatie.moduleUit);
  }

  private vanObjectfunctie(naam: string, van: Waarde): Waarde {
    if (van.k !== 'object' || van.open) return ONBEKEND;
    const paren = [...van.velden];
    if (naam === 'keys') return { k: 'lijst', delen: paren.map(([sleutel]) => vast(sleutel)) };
    if (naam === 'values') return { k: 'lijst', delen: paren.map(([, waarde]) => waarde) };
    if (naam !== 'entries') return ONBEKEND;
    return { k: 'lijst', delen: paren.map(([sleutel, w]) => ({ k: 'lijst', delen: [vast(sleutel), w] })) };
  }

  private vanLijst(delen: Waarde[], naam: string, argument: Waarde): Waarde {
    if (naam === 'includes' || naam === 'has') {
      if (argument.k !== 'vast') return ONBEKEND;
      if (delen.some((d) => d.k === 'vast' && d.v === argument.v)) return vast(true);
      return delen.some((d) => d.k === 'onbekend') ? ONBEKEND : vast(false);
    }
    if (argument.k !== 'functie' || !['some', 'every', 'filter', 'find', 'map'].includes(naam)) return ONBEKEND;
    const uitkomsten = delen.map((d) => this.roep(argument, [d]));
    if (naam === 'map') return { k: 'lijst', delen: uitkomsten };
    const oordelen = uitkomsten.map((u) => this.waar(u));
    if (naam === 'some' && oordelen.includes(true)) return vast(true);
    if (naam === 'every' && oordelen.includes(false)) return vast(false);
    if (oordelen.includes(null)) return ONBEKEND;
    if (naam === 'some') return vast(false);
    if (naam === 'every') return vast(true);
    if (naam === 'find') return delen[oordelen.indexOf(true)] ?? NIETS;
    return { k: 'lijst', delen: delen.filter((_, i) => oordelen[i]) };
  }

  /** `lui(() => import('./pages/X'))`, ook met `.then((m) => ({ default: m.Naam }))`. */
  private vanLazy(node: ts.CallExpression): Waarde {
    let pad: string | null = null;
    doorloop(node, (n) => {
      if (tsc.isCallExpression(n) && n.expression.kind === tsc.SyntaxKind.ImportKeyword) {
        const [verwijzing] = n.arguments;
        if (tsc.isStringLiteral(verwijzing)) {
          pad = this.bron.zoekImport(node.getSourceFile().fileName, verwijzing.text);
        }
      }
    });
    const naam = /default:\s*\w+\.(\w+)/.exec(node.getText())?.[1] ?? 'default';
    return pad ? this.vanExport(pad, naam) : ONBEKEND;
  }

  private bind(functie: Waarde & { k: 'functie' }, argumenten: Waarde[]): Omgeving {
    const omgeving = new Omgeving(functie.node, functie.omgeving);
    functie.node.parameters.forEach((parameter, i) => {
      let waarde = parameter.dotDotDotToken ? ONBEKEND : (argumenten[i] ?? NIETS);
      if (waarde.k === 'vast' && waarde.v === undefined && parameter.initializer) {
        waarde = this.waarde(parameter.initializer, omgeving);
      }
      omgeving.waarden.set(parameter, waarde);
    });
    return omgeving;
  }

  /** Wat een functie teruggeeft, zonder de verzoeken erin te tellen. */
  private roep(functie: Waarde & { k: 'functie' }, argumenten: Waarde[]): Waarde {
    const { node } = functie;
    if (!node.body || this.rekenstapel.has(node)) return ONBEKEND;
    // Een async functie geeft een belofte; wat erin zit weten we hier niet.
    if (tsc.getModifiers(node)?.some((w) => w.kind === tsc.SyntaxKind.AsyncKeyword)) return ONBEKEND;
    this.rekenstapel.add(node);
    const omgeving = this.bind(functie, argumenten);
    const mogelijk: Waarde[] = [];
    if (!tsc.isBlock(node.body)) mogelijk.push(this.waarde(node.body, omgeving));
    else if (!this.zoekUitkomst(node.body.statements, omgeving, mogelijk)) mogelijk.push(NIETS);
    this.rekenstapel.delete(node);
    return this.eensgezind(mogelijk);
  }

  /** Verzamelt de mogelijke uitkomsten; true als de functie hier zeker stopt. */
  private zoekUitkomst(opdrachten: readonly ts.Statement[], omgeving: Omgeving, mogelijk: Waarde[]): boolean {
    for (const opdracht of opdrachten) {
      if (tsc.isReturnStatement(opdracht)) {
        mogelijk.push(opdracht.expression ? this.waarde(opdracht.expression, omgeving) : NIETS);
        return true;
      }
      if (tsc.isThrowStatement(opdracht)) return true;
      if (tsc.isBlock(opdracht)) {
        if (this.zoekUitkomst(opdracht.statements, omgeving, mogelijk)) return true;
      } else if (tsc.isIfStatement(opdracht)) {
        const oordeel = this.waar(this.waarde(opdracht.expression, omgeving));
        const dan = oordeel !== false && this.zoekUitkomst([opdracht.thenStatement], omgeving, mogelijk);
        const anders =
          oordeel !== true &&
          !!opdracht.elseStatement &&
          this.zoekUitkomst([opdracht.elseStatement], omgeving, mogelijk);
        if ((oordeel === true && dan) || (oordeel === false && anders) || (dan && anders)) return true;
      } else if (!tsc.isVariableStatement(opdracht) && !tsc.isExpressionStatement(opdracht)) {
        let geeftTerug = false;
        doorloop(opdracht, (n) => {
          if (isFunctie(n)) return false;
          if (tsc.isReturnStatement(n)) geeftTerug = true;
        });
        if (geeftTerug) mogelijk.push(ONBEKEND);
      }
    }
    return false;
  }

  // --- Uitvoeren ------------------------------------------------------------

  /** Voert een functie uit en telt de verzoeken erin. */
  private voerUit(functie: Waarde, argumenten: Waarde[], zeker: boolean): void {
    if (functie.k === 'zetter') {
      this.zet(functie, argumenten[0] ?? NIETS);
      return;
    }
    if (functie.k !== 'functie' || !functie.node.body) return;
    if (this.stapel.includes(functie.node) || this.stapel.length > MAX_DIEPTE) return;
    this.stapel.push(functie.node);
    const omgeving = this.bind(functie, argumenten);
    const { body } = functie.node;
    if (tsc.isBlock(body)) this.doeOpdrachten(body.statements, omgeving, zeker);
    else this.doe(body, omgeving, zeker);
    this.stapel.pop();
  }

  private zet(zetter: Waarde & { k: 'zetter' }, naar: Waarde): void {
    const { begin } = zetter;
    if (begin.k === 'vast' && naar.k === 'vast' && begin.v === naar.v) return;
    this.nieuwGezet.add(zetter.staat);
  }

  /** Geeft terug of de functie hier zeker stopt. */
  private doeOpdrachten(opdrachten: readonly ts.Statement[], omgeving: Omgeving, zeker: boolean): boolean {
    let nu = zeker;
    for (const opdracht of opdrachten) {
      if (tsc.isFunctionDeclaration(opdracht)) continue;
      if (tsc.isReturnStatement(opdracht) || tsc.isThrowStatement(opdracht)) {
        if (opdracht.expression) this.doe(opdracht.expression, omgeving, nu);
        return true;
      }
      if (tsc.isBlock(opdracht)) {
        if (this.doeOpdrachten(opdracht.statements, omgeving, nu)) return true;
      } else if (tsc.isIfStatement(opdracht)) {
        this.doe(opdracht.expression, omgeving, nu);
        const oordeel = this.waar(this.waarde(opdracht.expression, omgeving));
        const tak = oordeel === null ? false : nu;
        const dan = oordeel !== false && this.doeOpdrachten([opdracht.thenStatement], omgeving, tak);
        const anders =
          oordeel !== true && !!opdracht.elseStatement && this.doeOpdrachten([opdracht.elseStatement], omgeving, tak);
        if ((oordeel === true && dan) || (oordeel === false && anders) || (dan && anders)) return true;
        if ((dan || anders) && !LAADT.test(opdracht.expression.getText())) nu = false;
      } else if (tsc.isTryStatement(opdracht)) {
        const klaar = this.doeOpdrachten(opdracht.tryBlock.statements, omgeving, nu);
        if (opdracht.finallyBlock) this.doeOpdrachten(opdracht.finallyBlock.statements, omgeving, nu);
        if (klaar) return true;
      } else if (tsc.isExpressionStatement(opdracht) || tsc.isVariableStatement(opdracht)) {
        this.doe(opdracht, omgeving, nu);
      } else if (tsc.isSwitchStatement(opdracht)) {
        this.doe(opdracht.expression, omgeving, nu);
        opdracht.caseBlock.clauses.forEach((geval) => this.doeOpdrachten(geval.statements, omgeving, false));
      } else {
        // Lussen: het aantal rondes hangt van gegevens af.
        tsc.forEachChild(opdracht, (kind) => {
          if (tsc.isBlock(kind)) this.doeOpdrachten(kind.statements, omgeving, false);
          else this.doe(kind, omgeving, false);
        });
      }
    }
    return false;
  }

  private doe(node: ts.Node, omgeving: Omgeving, zeker: boolean): void {
    if (isFunctie(node) || tsc.isTypeNode(node)) return;
    if (tsc.isConditionalExpression(node)) {
      this.doe(node.condition, omgeving, zeker);
      const oordeel = this.waar(this.waarde(node.condition, omgeving));
      if (oordeel !== false) this.doe(node.whenTrue, omgeving, zeker && oordeel === true);
      if (oordeel !== true) this.doe(node.whenFalse, omgeving, zeker && oordeel === false);
      return;
    }
    if (tsc.isBinaryExpression(node)) {
      const soort = node.operatorToken.kind;
      const isEn = soort === tsc.SyntaxKind.AmpersandAmpersandToken;
      if (isEn || soort === tsc.SyntaxKind.BarBarToken || soort === tsc.SyntaxKind.QuestionQuestionToken) {
        this.doe(node.left, omgeving, zeker);
        const oordeel = this.waar(this.waarde(node.left, omgeving));
        if (oordeel !== !isEn) this.doe(node.right, omgeving, zeker && oordeel === isEn);
        return;
      }
    }
    if (tsc.isCallExpression(node)) return this.doeAanroep(node, omgeving, zeker);
    if (tsc.isJsxElement(node)) return this.doeOnderdeel(node.openingElement, node.children, omgeving, zeker);
    if (tsc.isJsxSelfClosingElement(node)) return this.doeOnderdeel(node, [], omgeving, zeker);
    if (tsc.isIdentifier(node) || tsc.isPropertyAccessExpression(node)) {
      if (tsc.isPropertyAccessExpression(node)) this.doe(node.expression, omgeving, zeker);
      // `{children}` of een onderdeel dat als eigenschap is meegegeven.
      if (!komtInBeeld(node)) return;
      const waarde = this.waarde(node, omgeving);
      if (waarde.k === 'jsx') this.doeJsx(waarde, zeker);
      return;
    }
    tsc.forEachChild(node, (kind) => this.doe(kind, omgeving, zeker));
  }

  private doeJsx(waarde: Waarde & { k: 'jsx' }, zeker: boolean): void {
    waarde.nodes.forEach((n) => this.doe(n, waarde.omgeving, zeker));
  }

  private registreer(node: ts.Node, zeker: boolean): void {
    const aanroep = this.api.perNode.get(node);
    if (!aanroep) return;
    const weg = this.stapel.map((f) => naamVan(f)).filter((naam) => naam !== null);
    const via = weg[weg.length - 2] ?? weg[weg.length - 1] ?? '';
    const sleutel = `${aanroep.plek} ${via}`;
    const eerder = this.ladingen.get(sleutel);
    if (eerder && (eerder.zeker || !zeker)) return;
    this.ladingen.set(sleutel, { aanroep, zeker, weg, via });
  }

  private doeAanroep(node: ts.CallExpression, omgeving: Omgeving, zeker: boolean): void {
    this.registreer(node, zeker);
    const { expression } = node;
    const isLid = tsc.isPropertyAccessExpression(expression);
    const naam = isLid ? expression.name.text : tsc.isIdentifier(expression) ? expression.text : '';
    if (NOOIT.has(naam)) return;
    if (naam === 'fetch' || (isLid && expression.expression.getText() === 'axios')) {
      if (node.arguments[0]) this.registreer(node.arguments[0], zeker);
    }

    const argumenten = node.arguments.map((a) => this.waarde(a, omgeving));
    if (HAALT_OP.has(naam)) {
      const [opties] = argumenten;
      if (opties?.k !== 'object') return;
      const enabled = opties.velden.get('enabled') ?? (opties.open ? ONBEKEND : vast(true));
      const oordeel = enabled.k === 'vast' && enabled.v === undefined ? true : this.waar(enabled);
      if (oordeel !== false) this.voerUit(this.lid(opties, 'queryFn'), [ONBEKEND], zeker && oordeel === true);
      return;
    }
    if (isLid) this.doe(expression.expression, omgeving, zeker);
    node.arguments.forEach((a) => this.doe(a, omgeving, zeker));

    if (DIRECT.has(naam) || naam === 'then' || naam === 'finally') {
      argumenten.slice(0, 1).forEach((a) => this.voerUit(a, [ONBEKEND], zeker));
      return;
    }
    if (naam === 'useState') {
      this.voerUit(argumenten[0] ?? NIETS, [], zeker);
      return;
    }
    if (isLid && PER_DEEL.has(naam)) {
      const van = this.waarde(expression.expression, omgeving);
      if (van.k === 'lijst') van.delen.forEach((deel) => this.voerUit(argumenten[0] ?? NIETS, [deel], zeker));
      else this.voerUit(argumenten[0] ?? NIETS, [ONBEKEND, ONBEKEND], false);
      return;
    }

    const functie = this.waarde(expression, omgeving);
    if (functie.k === 'functie' || functie.k === 'zetter') this.voerUit(functie, argumenten, zeker);
    // Een zetter die aan iets van buiten wordt gegeven, kan altijd worden aangeroepen.
    else argumenten.forEach((a) => a.k === 'zetter' && this.nieuwGezet.add(a.staat));
  }

  private doeOnderdeel(
    kop: ts.JsxOpeningElement | ts.JsxSelfClosingElement,
    kinderen: readonly ts.JsxChild[],
    omgeving: Omgeving,
    zeker: boolean,
  ): void {
    const naam = kop.tagName;
    const eigen = tsc.isIdentifier(naam) && /^[A-Z]/.test(naam.text) ? this.waarde(naam, omgeving) : ONBEKEND;
    const velden = new Map<string, Waarde>();
    let open = false;
    for (const deel of kop.attributes.properties) {
      if (tsc.isJsxSpreadAttribute(deel)) {
        const waarde = this.waarde(deel.expression, omgeving);
        if (waarde.k === 'object') waarde.velden.forEach((v, sleutel) => velden.set(sleutel, v));
        if (waarde.k !== 'object' || waarde.open) open = true;
        continue;
      }
      const { initializer } = deel;
      const inhoud = initializer && tsc.isJsxExpression(initializer) ? initializer.expression : initializer;
      if (inhoud && eigen.k !== 'functie' && deel.name.getText() !== 'fallback') this.doe(inhoud, omgeving, zeker);
      if (eigen.k === 'functie') {
        velden.set(deel.name.getText(), inhoud ? this.waarde(inhoud as ts.Expression, omgeving) : vast(true));
      }
    }

    if (eigen.k !== 'functie') {
      // Een gewoon element of een onderdeel van buiten: de kinderen komen in beeld.
      kinderen.forEach((kind) => this.doe(kind, omgeving, zeker));
      return;
    }
    const inhoud = kinderen.filter((kind) => !tsc.isJsxText(kind) || kind.text.trim() !== '');
    if (inhoud.length > 0) {
      const [enige] = inhoud;
      const alsFunctie =
        inhoud.length === 1 && tsc.isJsxExpression(enige) && enige.expression && isFunctie(kaal(enige.expression))
          ? enige.expression
          : null;
      velden.set('children', alsFunctie ? this.waarde(alsFunctie, omgeving) : { k: 'jsx', nodes: inhoud, omgeving });
    }
    this.voerUit(eigen, [{ k: 'object', velden, open }, ONBEKEND], zeker);
  }
}

/** De naam van een functie, of van de constante waar hij in staat. */
function naamVan(functie: Functie): string | null {
  if (functie.name) return functie.name.text;
  let ouder: ts.Node = functie.parent;
  while (tsc.isCallExpression(ouder)) ouder = ouder.parent;
  return tsc.isVariableDeclaration(ouder) && tsc.isIdentifier(ouder.name) ? ouder.name.text : null;
}
