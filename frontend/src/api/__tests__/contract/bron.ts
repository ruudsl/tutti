/**
 * Broncode lezen met de TypeScript-compiler, zonder typecontrole.
 *
 * Een volledig programma met types opbouwen kost op deze codebase tien
 * seconden of meer. Voor de contracttest is alleen nodig: de syntaxboom, waar
 * een naam is gedeclareerd, en naar welk bestand een import wijst. Dat staat
 * hier.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type ts from 'typescript';
import { tsc } from './compiler';

/** Haalt haakjes, `as X`, `x!` en `satisfies X` om een expressie weg. */
export function kaal(node: ts.Expression): ts.Expression {
  let huidig = node;
  while (
    tsc.isParenthesizedExpression(huidig) ||
    tsc.isAsExpression(huidig) ||
    tsc.isNonNullExpression(huidig) ||
    tsc.isSatisfiesExpression(huidig)
  ) {
    huidig = huidig.expression;
  }
  return huidig;
}

export type Declaratie =
  | ts.VariableDeclaration
  | ts.BindingElement
  | ts.ParameterDeclaration
  | ts.FunctionDeclaration
  | ts.ClassDeclaration
  | ts.ImportSpecifier
  | ts.ImportClause
  | ts.NamespaceImport;

export type Functie = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;

export function isFunctie(node: ts.Node): node is Functie {
  return tsc.isFunctionDeclaration(node) || tsc.isFunctionExpression(node) || tsc.isArrowFunction(node);
}

/** De naam van een eigenschap in een objectliteral of -patroon, als die vast ligt. */
export function eigenschapsnaam(naam: ts.PropertyName | ts.BindingName | undefined): string | null {
  if (naam && (tsc.isIdentifier(naam) || tsc.isStringLiteral(naam) || tsc.isNumericLiteral(naam))) return naam.text;
  return null;
}

export class Broncode {
  private readonly bestanden = new Map<string, ts.SourceFile>();
  private readonly namen = new Map<ts.Node, Map<string, Declaratie>>();
  private readonly paden = new Map<string, string | null>();
  private readonly exports = new Map<string, Declaratie | ts.Expression | null>();

  /** `map` is de map src van de frontend of de backend. */
  constructor(readonly map: string) {}

  lees(pad: string): ts.SourceFile {
    let bestand = this.bestanden.get(pad);
    if (!bestand) {
      bestand = this.ontleed(pad, readFileSync(pad, 'utf8'));
    }
    return bestand;
  }

  /** Voor de zelftests: een verzonnen bestand toevoegen of vervangen. */
  ontleed(pad: string, tekst: string): ts.SourceFile {
    const soort = pad.endsWith('.tsx') ? tsc.ScriptKind.TSX : tsc.ScriptKind.TS;
    // Zonder JSDoc: de routers staan vol Swagger-commentaar dat hier niets toevoegt.
    const opties = { languageVersion: tsc.ScriptTarget.Latest, jsDocParsingMode: tsc.JSDocParsingMode.ParseNone };
    const bestand = tsc.createSourceFile(pad, tekst, opties, true, soort);
    this.bestanden.set(pad, bestand);
    return bestand;
  }

  /** Alle bronbestanden, zonder tests en de testopstelling. */
  alleBestanden(map = this.map): string[] {
    return readdirSync(map).flatMap((naam) => {
      const pad = join(map, naam);
      if (statSync(pad).isDirectory()) {
        return naam === '__tests__' || pad === join(this.map, 'test') ? [] : this.alleBestanden(pad);
      }
      return /\.tsx?$/.test(naam) && !/\.(test|d)\.tsx?$/.test(naam) ? [pad] : [];
    });
  }

  /** 'pages/Users.tsx:42' */
  plek(node: ts.Node): string {
    return `${this.naam(node)}:${this.regel(node)}`;
  }

  naam(node: ts.Node): string {
    return relative(this.map, node.getSourceFile().fileName).split('\\').join('/');
  }

  regel(node: ts.Node): number {
    const bestand = node.getSourceFile();
    return bestand.getLineAndCharacterOfPosition(node.getStart(bestand)).line + 1;
  }

  /** Het bestand waar een relatieve import naar wijst; null voor een pakket. */
  zoekImport(vanuit: string, verwijzing: string): string | null {
    if (!verwijzing.startsWith('.')) return null;
    const basis = resolve(dirname(vanuit), verwijzing);
    let gevonden = this.paden.get(basis);
    if (gevonden === undefined) {
      gevonden =
        ['.ts', '.tsx', '/index.ts', '/index.tsx', '']
          .map((achtervoegsel) => basis + achtervoegsel)
          .find((pad) => this.bestanden.has(pad) || (/\.tsx?$/.test(pad) && existsSync(pad))) ?? null;
      this.paden.set(basis, gevonden);
    }
    return gevonden;
  }

  /** De declaratie van een naam, gezien vanaf deze plek; null als hij van buiten komt. */
  zoekDeclaratie(id: ts.Identifier): Declaratie | null {
    let plek: ts.Node | undefined = id.parent;
    while (plek) {
      const gevonden = this.namenIn(plek).get(id.text);
      if (gevonden) return gevonden;
      plek = plek.parent;
    }
    return null;
  }

  private namenIn(plek: ts.Node): Map<string, Declaratie> {
    const bekend = this.namen.get(plek);
    if (bekend) return bekend;

    const namen = new Map<string, Declaratie>();
    const bind = (naam: ts.BindingName, declaratie: Declaratie) => {
      if (tsc.isIdentifier(naam)) {
        namen.set(naam.text, declaratie);
        return;
      }
      for (const deel of naam.elements) {
        if (tsc.isBindingElement(deel)) bind(deel.name, deel);
      }
    };
    const bindLijst = (lijst: ts.VariableDeclarationList) => lijst.declarations.forEach((d) => bind(d.name, d));

    if (isFunctie(plek) || tsc.isMethodDeclaration(plek) || tsc.isConstructorDeclaration(plek)) {
      plek.parameters.forEach((p) => bind(p.name, p));
    }
    if (tsc.isBlock(plek) || tsc.isSourceFile(plek) || tsc.isCaseClause(plek) || tsc.isDefaultClause(plek)) {
      for (const opdracht of plek.statements) {
        if (tsc.isVariableStatement(opdracht)) bindLijst(opdracht.declarationList);
        else if ((tsc.isFunctionDeclaration(opdracht) || tsc.isClassDeclaration(opdracht)) && opdracht.name) {
          namen.set(opdracht.name.text, opdracht);
        } else if (tsc.isImportDeclaration(opdracht) && opdracht.importClause) {
          const { importClause } = opdracht;
          if (importClause.name) namen.set(importClause.name.text, importClause);
          const benoemd = importClause.namedBindings;
          if (benoemd && tsc.isNamespaceImport(benoemd)) namen.set(benoemd.name.text, benoemd);
          else if (benoemd) benoemd.elements.forEach((e) => namen.set(e.name.text, e));
        }
      }
    }
    if (
      (tsc.isForStatement(plek) || tsc.isForOfStatement(plek) || tsc.isForInStatement(plek)) &&
      plek.initializer &&
      tsc.isVariableDeclarationList(plek.initializer)
    ) {
      bindLijst(plek.initializer);
    }
    if (tsc.isCatchClause(plek) && plek.variableDeclaration) {
      bind(plek.variableDeclaration.name, plek.variableDeclaration);
    }
    this.namen.set(plek, namen);
    return namen;
  }

  /** Waar een import vandaan komt: het bestand en de naam van de export daar. */
  herkomst(declaratie: Declaratie): { pad: string | null; pakket: string; naam: string } | null {
    if (!tsc.isImportSpecifier(declaratie) && !tsc.isImportClause(declaratie) && !tsc.isNamespaceImport(declaratie)) {
      return null;
    }
    let opdracht: ts.Node = declaratie;
    while (!tsc.isImportDeclaration(opdracht)) opdracht = opdracht.parent;
    const pakket = (opdracht.moduleSpecifier as ts.StringLiteral).text;
    const naam = tsc.isImportSpecifier(declaratie)
      ? (declaratie.propertyName ?? declaratie.name).text
      : tsc.isNamespaceImport(declaratie)
        ? '*'
        : 'default';
    return { pad: this.zoekImport(opdracht.getSourceFile().fileName, pakket), pakket, naam };
  }

  /**
   * Wat een bestand onder deze naam exporteert, dwars door doorgeefexports
   * heen. Geeft een declaratie, of een expressie bij `export default <expr>`.
   */
  zoekExport(pad: string, naam: string, gezien = new Set<string>()): Declaratie | ts.Expression | null {
    const sleutel = `${pad}#${naam}`;
    if (gezien.has(sleutel)) return null;
    let gevonden = this.exports.get(sleutel);
    if (gevonden === undefined) {
      gezien.add(sleutel);
      gevonden = this.zoekExportIn(pad, naam, gezien);
      this.exports.set(sleutel, gevonden);
    }
    return gevonden;
  }

  private zoekExportIn(pad: string, naam: string, gezien: Set<string>): Declaratie | ts.Expression | null {
    const bestand = this.lees(pad);

    for (const opdracht of bestand.statements) {
      if (tsc.isExportAssignment(opdracht) && naam === 'default') return this.volg(opdracht.expression, gezien);
      if (tsc.isFunctionDeclaration(opdracht) || tsc.isClassDeclaration(opdracht)) {
        const wijzigers = tsc.getModifiers(opdracht) ?? [];
        const geexporteerd = wijzigers.some((w) => w.kind === tsc.SyntaxKind.ExportKeyword);
        const standaard = wijzigers.some((w) => w.kind === tsc.SyntaxKind.DefaultKeyword);
        if (geexporteerd && (standaard ? naam === 'default' : opdracht.name?.text === naam)) return opdracht;
      }
      if (
        tsc.isVariableStatement(opdracht) &&
        (tsc.getModifiers(opdracht) ?? []).some((w) => w.kind === tsc.SyntaxKind.ExportKeyword)
      ) {
        const gevonden = opdracht.declarationList.declarations.find(
          (d) => tsc.isIdentifier(d.name) && d.name.text === naam,
        );
        if (gevonden) return gevonden;
      }
      if (tsc.isExportDeclaration(opdracht)) {
        const doel = opdracht.moduleSpecifier
          ? this.zoekImport(pad, (opdracht.moduleSpecifier as ts.StringLiteral).text)
          : null;
        if (opdracht.exportClause && tsc.isNamedExports(opdracht.exportClause)) {
          const deel = opdracht.exportClause.elements.find((e) => e.name.text === naam);
          if (!deel) continue;
          const bronnaam = (deel.propertyName ?? deel.name).text;
          if (doel) return this.zoekExport(doel, bronnaam, gezien);
          if (opdracht.moduleSpecifier) return null;
          const lokaal = this.namenIn(bestand).get(bronnaam);
          return lokaal ? this.volgDeclaratie(lokaal, gezien) : null;
        }
        if (!opdracht.exportClause && doel && naam !== 'default') {
          const gevonden = this.zoekExport(doel, naam, gezien);
          if (gevonden) return gevonden;
        }
      }
    }
    return null;
  }

  /** Volgt een import naar de echte declaratie; andere declaraties blijven wat ze zijn. */
  volgDeclaratie(declaratie: Declaratie, gezien = new Set<string>()): Declaratie | ts.Expression | null {
    const herkomst = this.herkomst(declaratie);
    if (!herkomst) return declaratie;
    if (!herkomst.pad || herkomst.naam === '*') return null;
    return this.zoekExport(herkomst.pad, herkomst.naam, gezien);
  }

  private volg(expressie: ts.Expression, gezien: Set<string>): Declaratie | ts.Expression | null {
    const binnen = kaal(expressie);
    if (!tsc.isIdentifier(binnen)) return binnen;
    const declaratie = this.zoekDeclaratie(binnen);
    return declaratie ? this.volgDeclaratie(declaratie, gezien) : null;
  }
}

/** Loopt een boom af; de bezoeker geeft false terug om een tak over te slaan. */
export function doorloop(node: ts.Node, bezoek: (node: ts.Node) => boolean | void): void {
  if (bezoek(node) === false) return;
  tsc.forEachChild(node, (kind) => doorloop(kind, bezoek));
}
