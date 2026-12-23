/**
 * Alle verzoeken aan de backend die in de broncode van de frontend staan.
 *
 * Twee vormen: een aanroep van de axios-client (`api.get(...)`), en tekst die
 * met `/api/` begint (een `fetch`, een `href`, een `src`). Paden die uit
 * stukken zijn opgebouwd, worden uitgerekend: `/tickets/${id}${query}` wordt
 * '/tickets/' plus een variabel segment, omdat `query` een constante blijkt te
 * zijn die met een vraagteken begint of leeg is.
 *
 * Wat niet uit te rekenen is, komt terug met een `reden` in plaats van dat het
 * verdwijnt.
 */

import { join } from 'node:path';
import type ts from 'typescript';
import { tsc } from './compiler';
import { Broncode, doorloop, eigenschapsnaam, isFunctie, kaal } from './bron';
import type { Segment } from './backendroutes';

export interface Aanroep {
  node: ts.Node;
  plek: string;
  methode: string;
  /** De tekst van het pad zoals die in de broncode staat, voor de melding. */
  tekst: string;
  /** Alle vormen die het pad kan aannemen. Leeg als er een `reden` is. */
  varianten: Segment[][];
  reden?: string;
}

const METHODES = new Set(['get', 'post', 'put', 'patch', 'delete']);
const MAX_VARIANTEN = 200;

/** Een gat in een tekst: een waarde die pas bij het draaien bekend is. */
interface Gat {
  gat: string;
}
type Deel = string | Gat | { keuze: string };
type Tekst = Deel[];

export class Apiaanroepen {
  readonly aanroepen: Aanroep[] = [];
  readonly perNode = new Map<ts.Node, Aanroep>();
  private readonly client: string;

  constructor(
    private readonly bron: Broncode,
    bestanden = bron.alleBestanden(),
  ) {
    this.client = join(bron.map, 'api', 'client.ts');
    for (const pad of bestanden) this.leesBestand(bron.lees(pad));
  }

  /** Is deze naam de axios-client? Ook via `export { default as api } from './client'`. */
  private isClient(id: ts.Identifier): boolean {
    const declaratie = this.bron.zoekDeclaratie(id);
    if (!declaratie) return false;
    const herkomst = this.bron.herkomst(declaratie);
    if (!herkomst?.pad) return false;
    if (herkomst.naam === '*') return false;
    if (herkomst.pad === this.client) return herkomst.naam === 'default' || herkomst.naam === 'api';
    if (herkomst.naam !== 'default' && herkomst.naam !== 'api') return false;
    return this.bron.volgDeclaratie(declaratie)?.getSourceFile().fileName === this.client;
  }

  private leesBestand(bestand: ts.SourceFile) {
    if (bestand.fileName === this.client) return;
    const clientnamen = new Set<string>();
    doorloop(bestand, (node) => {
      if (tsc.isImportClause(node) || tsc.isImportSpecifier(node)) {
        if (node.name && this.isClient(node.name)) clientnamen.add(node.name.text);
        return;
      }
      if (tsc.isImportDeclaration(node)) return;
      if (tsc.isExportDeclaration(node) || tsc.isTypeNode(node)) return false;
      if (
        tsc.isIdentifier(node) &&
        clientnamen.has(node.text) &&
        !tsc.isImportSpecifier(node.parent) &&
        !tsc.isImportClause(node.parent) &&
        this.isGebruik(node) &&
        this.isClient(node)
      ) {
        // Het adres van de server opvragen is geen verzoek; de tekst die ermee
        // wordt gemaakt, komt bij leesTekst langs.
        if (node.parent.parent.getText() !== 'api.defaults.baseURL') this.leesClient(node);
        return;
      }
      if (tsc.isStringLiteralLike(node) || tsc.isTemplateExpression(node)) return this.leesTekst(node);
    });
  }

  /** Een naam die als waarde wordt gebruikt, niet als eigenschap of declaratie. */
  private isGebruik(id: ts.Identifier): boolean {
    const ouder = id.parent;
    if (tsc.isPropertyAccessExpression(ouder)) return ouder.expression === id;
    if (tsc.isPropertyAssignment(ouder)) return ouder.initializer === id;
    return !tsc.isVariableDeclaration(ouder) || ouder.initializer === id;
  }

  private voegToe(aanroep: Aanroep) {
    this.aanroepen.push(aanroep);
    this.perNode.set(aanroep.node, aanroep);
  }

  private leesClient(id: ts.Identifier) {
    const lid = id.parent;
    const aanroep = lid.parent;
    const methode = tsc.isPropertyAccessExpression(lid) ? lid.name.text : null;
    if (!methode || !tsc.isCallExpression(aanroep) || aanroep.expression !== lid) {
      this.voegToe({
        node: id,
        plek: this.bron.plek(id),
        methode: '?',
        tekst: lid.getText(),
        varianten: [],
        reden: 'de client wordt anders gebruikt dan als api.<methode>(...)',
      });
      return;
    }
    if (methode === 'request') {
      const opties = aanroep.arguments[0] && kaal(aanroep.arguments[0]);
      const url = opties && tsc.isObjectLiteralExpression(opties) ? eigenschap(opties, 'url') : null;
      const soort = opties && tsc.isObjectLiteralExpression(opties) ? eigenschap(opties, 'method') : null;
      const tekst = soort && kaal(soort);
      this.voegPadToe(aanroep, tekst && tsc.isStringLiteralLike(tekst) ? tekst.text.toLowerCase() : 'get', url);
      return;
    }
    this.voegPadToe(aanroep, methode, aanroep.arguments[0] ?? null);
  }

  private voegPadToe(node: ts.Node, methode: string, pad: ts.Expression | null) {
    const basis = { node, plek: this.bron.plek(node), methode, tekst: pad?.getText() ?? '' };
    if (!METHODES.has(methode) || !pad) {
      this.voegToe({ ...basis, varianten: [], reden: `onbekende methode of geen pad: ${methode}` });
      return;
    }
    const uitkomst = naarSegmenten(this.teksten(pad).map((t) => ['/api', ...t]));
    this.voegToe({ ...basis, ...uitkomst });
  }

  /** Losse tekst: alleen interessant als hij met '/api/' begint. */
  private leesTekst(node: ts.StringLiteralLike | ts.TemplateExpression): boolean {
    if (!node.getText().includes('/api/') && !tsc.isTemplateExpression(node)) return true;
    // `url.pathname.startsWith('/api/')` in de service worker is geen verzoek.
    const ouder = node.parent;
    if (tsc.isCallExpression(ouder) && ouder.expression.getText().endsWith('.startsWith')) return true;

    let geheel: ts.Expression = node;
    while (tsc.isBinaryExpression(geheel.parent) && geheel.parent.operatorToken.kind === tsc.SyntaxKind.PlusToken) {
      geheel = geheel.parent;
    }
    const teksten = this.teksten(geheel).filter((t) => samengevoegd(t).startsWith('/api/'));
    if (teksten.length === 0) return true;
    this.voegToe({
      node: geheel,
      plek: this.bron.plek(geheel),
      methode: methodeVanFetch(geheel),
      tekst: geheel.getText(),
      ...naarSegmenten(teksten),
    });
    return false;
  }

  /** Alle teksten die een expressie kan opleveren. */
  teksten(node: ts.Expression, diepte = 0): Tekst[] {
    const binnen = kaal(node);
    const gat: Tekst[] = [[{ gat: binnen.getText() }]];
    if (diepte > 12) return gat;
    const dieper = (n: ts.Expression) => this.teksten(n, diepte + 1);

    if (tsc.isStringLiteralLike(binnen) || tsc.isNumericLiteral(binnen)) return [[binnen.text]];
    if (tsc.isTemplateExpression(binnen)) {
      return combineer([
        [[binnen.head.text]],
        ...binnen.templateSpans.flatMap((s) => [dieper(s.expression), [[s.literal.text]]]),
      ]);
    }
    if (tsc.isConditionalExpression(binnen)) return uniek([...dieper(binnen.whenTrue), ...dieper(binnen.whenFalse)]);
    if (tsc.isBinaryExpression(binnen)) {
      const soort = binnen.operatorToken.kind;
      if (soort === tsc.SyntaxKind.PlusToken) return combineer([dieper(binnen.left), dieper(binnen.right)]);
      if (soort === tsc.SyntaxKind.BarBarToken || soort === tsc.SyntaxKind.QuestionQuestionToken) {
        // Het adres van de server is een instelling; voor het pad telt de terugval.
        if (binnen.left.getText().startsWith('import.meta.env')) return dieper(binnen.right);
        if (binnen.left.getText() === 'api.defaults.baseURL') return [['/api']];
        return uniek([...dieper(binnen.left), ...dieper(binnen.right)]);
      }
      return gat;
    }
    if (tsc.isCallExpression(binnen)) {
      if (tsc.isIdentifier(binnen.expression)) {
        const naam = binnen.expression.text;
        if (['encodeURIComponent', 'String'].includes(naam) && binnen.arguments[0]) return dieper(binnen.arguments[0]);
        return this.uitFunctie(binnen.expression, diepte) ?? gat;
      }
      return gat;
    }
    if (tsc.isIdentifier(binnen)) return this.uitNaam(binnen, diepte) ?? gat;
    return gat;
  }

  /** Wat een eigen hulpfunctie teruggeeft, zoals `bouwQuery(filters)`. */
  private uitFunctie(naam: ts.Identifier, diepte: number): Tekst[] | null {
    const declaratie = this.bron.zoekDeclaratie(naam);
    const echt = declaratie && this.bron.volgDeclaratie(declaratie);
    const functie = echt && tsc.isVariableDeclaration(echt) && echt.initializer ? kaal(echt.initializer) : echt;
    if (!functie || !isFunctie(functie) || !functie.body) return null;
    if (!tsc.isBlock(functie.body)) return this.teksten(functie.body, diepte + 1);
    const teksten: Tekst[] = [];
    doorloop(functie.body, (n) => {
      if (isFunctie(n)) return false;
      if (tsc.isReturnStatement(n) && n.expression) teksten.push(...this.teksten(n.expression, diepte + 1));
    });
    return teksten.length > 0 ? uniek(teksten) : null;
  }

  private uitNaam(id: ts.Identifier, diepte: number): Tekst[] | null {
    const declaratie = this.bron.zoekDeclaratie(id);
    if (!declaratie) return null;
    if (tsc.isBindingElement(declaratie)) return null;
    if (tsc.isParameter(declaratie)) {
      return this.uitType(declaratie.type, declaratie) ?? this.uitAanroepers(declaratie, diepte);
    }
    const echt = this.bron.volgDeclaratie(declaratie);
    if (!echt || !tsc.isVariableDeclaration(echt)) return null;
    if (tsc.getCombinedNodeFlags(echt) & tsc.NodeFlags.Const) {
      return echt.initializer ? this.teksten(echt.initializer, diepte + 1) : null;
    }

    // Een `let`: alles wat er in hetzelfde blok aan wordt toegekend.
    let blok: ts.Node = echt;
    while (!tsc.isBlock(blok) && !tsc.isSourceFile(blok)) blok = blok.parent;
    let teksten = echt.initializer ? this.teksten(echt.initializer, diepte + 1) : [];
    doorloop(blok, (n) => {
      if (!tsc.isBinaryExpression(n) || !tsc.isIdentifier(n.left) || n.left.text !== id.text) return;
      const erbij = () => this.teksten(n.right, diepte + 1);
      if (n.operatorToken.kind === tsc.SyntaxKind.EqualsToken) teksten = uniek([...teksten, ...erbij()]);
      if (n.operatorToken.kind === tsc.SyntaxKind.PlusEqualsToken) {
        teksten = uniek([...teksten, ...combineer([teksten, erbij()])]);
      }
    });
    return teksten.length > 0 ? teksten : null;
  }

  /**
   * Een parameter van een hulpfunctie die het bestand niet verlaat, zoals
   * `downloadExport(endpoint)`: wat de aanroepers in dit bestand meegeven.
   */
  private uitAanroepers(parameter: ts.ParameterDeclaration, diepte: number): Tekst[] | null {
    const functie = parameter.parent;
    if (!tsc.isFunctionDeclaration(functie) || !functie.name || tsc.getModifiers(functie)?.some(isExport)) return null;
    const naam = functie.name.text;
    const plaats = functie.parameters.indexOf(parameter);
    const teksten: Tekst[] = [];
    let volledig = true;
    doorloop(functie.getSourceFile(), (n) => {
      if (!tsc.isCallExpression(n) || !tsc.isIdentifier(n.expression) || n.expression.text !== naam) return;
      if (n.arguments[plaats]) teksten.push(...this.teksten(n.arguments[plaats], diepte + 1));
      else volledig = false;
    });
    return volledig && teksten.length > 0 ? uniek(teksten) : null;
  }

  /** Een parameter met een vaste keuze: `type: 'concert' | 'rehearsal'`, ook via een type-alias. */
  private uitType(type: ts.TypeNode | undefined, plek: ts.Node): Tekst[] | null {
    if (!type) return null;
    if (tsc.isTypeReferenceNode(type) && tsc.isIdentifier(type.typeName)) {
      const { text } = type.typeName;
      // `<S extends ImportSoort>(soort: S)`
      let functie: ts.Node | undefined = plek;
      while (functie && !isFunctie(functie)) functie = functie.parent;
      const generiek = functie?.typeParameters?.find((p) => p.name.text === text);
      if (generiek) return this.uitType(generiek.constraint, plek.getSourceFile());
      const alias = plek
        .getSourceFile()
        .statements.find((s): s is ts.TypeAliasDeclaration => tsc.isTypeAliasDeclaration(s) && s.name.text === text);
      return alias ? this.uitType(alias.type, alias) : null;
    }
    const leden = tsc.isUnionTypeNode(type) ? [...type.types] : [type];
    const waarden = leden.map((lid) =>
      tsc.isLiteralTypeNode(lid) && tsc.isStringLiteral(lid.literal) ? lid.literal.text : null,
    );
    return waarden.every((w) => w !== null) ? waarden.map((w) => [{ keuze: w }]) : null;
  }
}

const isExport = (wijziger: ts.Modifier): boolean => wijziger.kind === tsc.SyntaxKind.ExportKeyword;

export function eigenschap(object: ts.ObjectLiteralExpression, naam: string): ts.Expression | null {
  for (const deel of object.properties) {
    if (tsc.isPropertyAssignment(deel) && eigenschapsnaam(deel.name) === naam) return deel.initializer;
    if (tsc.isShorthandPropertyAssignment(deel) && deel.name.text === naam) return deel.name;
  }
  return null;
}

function combineer(delen: Tekst[][]): Tekst[] {
  let uitkomst: Tekst[] = [[]];
  for (const keuzes of delen) {
    uitkomst = uitkomst.flatMap((begin) => keuzes.map((rest) => [...begin, ...rest]));
    if (uitkomst.length > MAX_VARIANTEN) return [[{ gat: 'te veel mogelijkheden' }]];
  }
  return uniek(uitkomst);
}

function uniek(teksten: Tekst[]): Tekst[] {
  return [...new Map(teksten.map((t) => [JSON.stringify(t), t])).values()];
}

function samengevoegd(tekst: Tekst): string {
  return tekst.map((d) => (typeof d === 'string' ? d : 'keuze' in d ? d.keuze : '\u0000')).join('');
}

/** Knipt de query eraf en verdeelt het pad in segmenten. */
function naarSegmenten(teksten: Tekst[]): Pick<Aanroep, 'varianten' | 'reden'> {
  const varianten = new Map<string, Segment[]>();
  for (const tekst of teksten) {
    const segmenten: Tekst[] = [[]];
    let klaar = false;
    for (const deel of tekst) {
      if (klaar) break;
      if (typeof deel !== 'string') {
        segmenten[segmenten.length - 1].push(deel);
        continue;
      }
      const [pad, query] = deel.split(/[?#]/, 2);
      pad.split('/').forEach((stuk, i) => {
        if (i > 0) segmenten.push([]);
        if (stuk) segmenten[segmenten.length - 1].push(stuk);
      });
      klaar = query !== undefined;
    }

    const uitkomst: Segment[] = [];
    for (const segment of segmenten) {
      if (segment.length === 0) continue;
      const [enige] = segment;
      if (segment.every((d) => typeof d === 'string')) uitkomst.push({ vast: segment.join('') });
      else if (segment.length > 1) {
        return { varianten: [], reden: `segment uit losse stukken: ${segment.map((d) => JSON.stringify(d)).join('')}` };
      } else if (typeof enige === 'object' && 'keuze' in enige) uitkomst.push({ vast: enige.keuze, uitKeuze: true });
      else if (typeof enige === 'object') uitkomst.push({ variabel: enige.gat });
    }
    varianten.set(JSON.stringify(uitkomst), uitkomst);
  }
  return { varianten: [...varianten.values()] };
}

/** `fetch(url, { method: 'POST' })` en `axios.post(url)`; al het andere is een GET. */
function methodeVanFetch(url: ts.Expression): string {
  const { parent } = url;
  if (!tsc.isCallExpression(parent) || parent.arguments[0] !== url) return 'get';
  if (tsc.isPropertyAccessExpression(parent.expression) && METHODES.has(parent.expression.name.text)) {
    return parent.expression.name.text;
  }
  const opties = parent.arguments[1] && kaal(parent.arguments[1]);
  const methode = opties && tsc.isObjectLiteralExpression(opties) ? eigenschap(opties, 'method') : null;
  return methode && tsc.isStringLiteralLike(methode) ? methode.text.toLowerCase() : 'get';
}

/** '/api/tickets/{ticketId}' */
export function alsPad(segmenten: Segment[]): string {
  return '/' + segmenten.map((s) => ('vast' in s ? s.vast : `{${s.variabel}}`)).join('/');
}
