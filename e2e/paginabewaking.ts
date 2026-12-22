/**
 * Alle pagina's uit het menu van een rol langslopen.
 *
 * Een pagina die een lid mag openen maar waarvan een aanroep een 403 of 500
 * geeft, ziet er vaak gewoon leeg uit. Daar valt niemand over, en een test die
 * alleen naar de kop kijkt ook niet. Deze hulpfuncties letten daarom op de
 * antwoorden zelf.
 *
 * De pagina's komen uit het menu van de applicatie en niet uit een lijst hier:
 * een nieuwe pagina doet vanzelf mee, en een pagina die een rol niet meer ziet
 * valt vanzelf af.
 */

import { expect, test, type Page, type Request } from '@playwright/test';

/** Eén mislukt antwoord van de API. */
export interface ApiFout {
  pagina: string;
  methode: string;
  pad: string;
  status: number;
}

/**
 * Een fout in de applicatie die gemeld is maar nog niet hersteld.
 *
 * Alleen wat hier precies in past wordt doorgelaten. Treedt een bekende fout
 * niet meer op, dan faalt de test ook: de regel moet dan weg, anders dekt hij
 * later ongemerkt een nieuwe fout toe.
 */
export interface BekendeFout extends ApiFout {
  reden: string;
}

/** Zo lang moet het stil zijn voordat een pagina als uitgeladen geldt. */
const STILTE_MS = 500;
const GEDULD_MS = 20000;

/** Volgt de /api-aanroepen van een pagina: wat er mislukt en wat er nog loopt. */
export class ApiBewaking {
  readonly fouten: ApiFout[] = [];
  private pagina = 'inloggen';
  private lopend = new Set<Request>();
  private laatsteActiviteit = Date.now();

  constructor(private readonly page: Page) {
    page.on('request', (verzoek) => {
      if (!this.isApi(verzoek)) return;
      this.lopend.add(verzoek);
      this.laatsteActiviteit = Date.now();
    });
    const afgerond = (verzoek: Request) => {
      if (this.lopend.delete(verzoek)) this.laatsteActiviteit = Date.now();
    };
    page.on('requestfinished', afgerond);
    // Ook een afgebroken verzoek: wegnavigeren breekt af wat nog liep
    page.on('requestfailed', afgerond);
    page.on('response', (antwoord) => {
      const verzoek = antwoord.request();
      // Er komt een nieuw document. Wat het vorige nog had lopen krijgt van
      // Playwright niet altijd een afronding en zou hier eeuwig blijven staan.
      if (verzoek.isNavigationRequest() && verzoek.frame() === page.mainFrame()) this.lopend.clear();
      if (!this.isApi(verzoek) || antwoord.status() < 400) return;
      const fout: ApiFout = {
        pagina: this.pagina,
        methode: verzoek.method(),
        pad: new URL(verzoek.url()).pathname,
        status: antwoord.status(),
      };
      // React Query en StrictMode herhalen aanroepen; één keer melden volstaat
      if (!this.fouten.some((f) => zelfdeFout(f, fout))) this.fouten.push(fout);
    });
  }

  private isApi(verzoek: Request): boolean {
    return new URL(verzoek.url()).pathname.startsWith('/api/');
  }

  /** Open een pagina; fouten vanaf nu horen bij dit pad. */
  async open(pad: string): Promise<void> {
    this.pagina = pad;
    this.laatsteActiviteit = Date.now();
    await this.page.goto(pad);
  }

  /** Wacht tot er geen aanroep meer loopt en er ook geen nieuwe bij komt. */
  async wachtTotUitgeladen(): Promise<void> {
    // De lijst van wat nog loopt, zodat de melding zegt wélke aanroep blijft hangen
    await expect
      .poll(
        () => {
          const paden = [...this.lopend].map((verzoek) => new URL(verzoek.url()).pathname);
          if (paden.length > 0) return paden;
          return Date.now() - this.laatsteActiviteit > STILTE_MS ? 'stil' : 'net klaar';
        },
        { message: `aanroepen op ${this.pagina} komen niet tot rust`, timeout: GEDULD_MS, intervals: [100] },
      )
      .toBe('stil');
  }
}

function zelfdeFout(a: ApiFout, b: ApiFout): boolean {
  return a.pagina === b.pagina && a.methode === b.methode && a.pad === b.pad && a.status === b.status;
}

/**
 * Controleer dat hier echt de gevraagde pagina staat.
 *
 * Zonder deze controle is "geen fouten" niets waard: het privacyscherm, de
 * rondleiding en het inlogscherm doen ook geen mislukte aanroepen.
 */
export async function verwachtPagina(page: Page, bewaking: ApiBewaking, pad: string): Promise<void> {
  const inhoud = page.locator('#main-content');
  // Eerst de kop, dan pas de stilte: vóór de kop is de code van de pagina nog
  // onderweg en is het om die reden stil. Het inlogscherm en het privacyscherm
  // hebben ook een kop, maar geen #main-content.
  await expect(inhoud.getByRole('heading', { level: 1 }).first(), `${pad} toont geen kop`).toBeVisible({
    timeout: GEDULD_MS,
  });
  await bewaking.wachtTotUitgeladen();

  expect(new URL(page.url()).pathname, `${pad} stuurt door naar een andere pagina`).toBe(pad);
  await expect(page.getByRole('dialog'), `er ligt een venster over ${pad}`).toHaveCount(0);
  await expect(page.locator('.not-found'), `${pad} bestaat niet`).toHaveCount(0);
  await expect(page.locator('.section-error'), `een onderdeel van ${pad} is vastgelopen`).toHaveCount(0);
}

/**
 * De paden uit het menu van de ingelogde gebruiker.
 *
 * Uit het menu voor kleine schermen: dat toont alles in één keer. De zijbalk
 * laat van een groep alleen de onderdelen zien als je erin zit. Beide worden
 * uit dezelfde lijst opgebouwd (components/Layout.tsx).
 *
 * @param uitModule een pad dat alleen met een ingeschakelde module in het menu
 *   staat. Zolang de modules nog niet zijn opgehaald is het menu korter.
 */
export async function leesMenu(page: Page, bewaking: ApiBewaking, uitModule: string): Promise<string[]> {
  const venster = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await bewaking.open('/');
  await page.getByRole('button', { name: 'Meer', exact: true }).click();

  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu.locator(`a[href="${uitModule}"]`)).toBeVisible();
  const paden = await menu.getByRole('link').evaluateAll((links) => links.map((l) => l.getAttribute('href') ?? ''));

  if (venster) await page.setViewportSize(venster);
  return [...new Set(paden)];
}

function regel(rol: string, fout: ApiFout): string {
  return `${rol} op ${fout.pagina}: ${fout.methode} ${fout.pad} gaf ${fout.status}`;
}

function meldNieuweFouten(rol: string, fouten: ApiFout[], bekend: BekendeFout[]): void {
  const nieuw = fouten.filter((f) => !bekend.some((b) => zelfdeFout(b, f)));
  expect
    .soft(
      nieuw.map((f) => regel(rol, f)),
      'mislukte aanroepen',
    )
    .toEqual([]);
}

/** Faal op elke API-fout die niet bekend is, en op elke bekende fout die weg is. */
export function verwachtGeenFouten(rol: string, fouten: ApiFout[], bekend: BekendeFout[] = []): void {
  meldNieuweFouten(rol, fouten, bekend);
  const verdwenen = bekend.filter((b) => !fouten.some((f) => zelfdeFout(b, f)));
  expect
    .soft(
      verdwenen.map((f) => regel(rol, f)),
      'deze bekende fout treedt niet meer op; haal hem uit de lijst in de test',
    )
    .toEqual([]);
}

/** Open elke pagina uit het menu en controleer dat hij laadt zonder API-fouten. */
export async function loopMenuLangs(
  page: Page,
  bewaking: ApiBewaking,
  rol: string,
  paden: string[],
  bekend: BekendeFout[] = [],
): Promise<void> {
  try {
    for (const pad of paden) {
      await test.step(`${rol}: ${pad}`, async () => {
        await bewaking.open(pad);
        await verwachtPagina(page, bewaking, pad);
      });
    }
  } catch (fout) {
    // Een pagina die niet laadt komt vaak door een mislukte aanroep. Meld die
    // erbij, anders staat er alleen dat de kop ontbreekt. Van de bekende
    // fouten valt nog niets te zeggen: hun pagina is misschien niet bezocht.
    meldNieuweFouten(rol, bewaking.fouten, bekend);
    throw fout;
  }
  verwachtGeenFouten(rol, bewaking.fouten, bekend);
}
