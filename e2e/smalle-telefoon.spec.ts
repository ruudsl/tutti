/**
 * Flow: de applicatie op een smalle telefoon.
 *
 * De bovenbalk staat op elke pagina. Past hij niet, dan schuift elke pagina
 * opzij en staan de laatste knoppen buiten beeld. Een tabel met veel kolommen
 * doet hetzelfde voor zijn eigen pagina. De componenttests merken dat niet:
 * jsdom kent geen breedtes. Vandaar hier, in een echte browser.
 */

import { test, expect, type Locator, type Page } from '@playwright/test';
import {
  E2E_ADMIN_EMAIL,
  E2E_ADMIN_PASSWORD,
  E2E_BEHEERDER_EMAIL,
  E2E_KAARTCONCERT_ID,
  E2E_LID_EMAIL,
  login,
  zetTaalVast,
} from './hulpfuncties';

const BREEDTE = 320;

async function verwachtBinnenBeeld(onderdeel: Locator): Promise<void> {
  await expect(onderdeel).toBeVisible();
  const vak = (await onderdeel.boundingBox())!;
  expect(vak.x).toBeGreaterThanOrEqual(0);
  expect(vak.x + vak.width).toBeLessThanOrEqual(BREEDTE);
}

async function verwachtNietOpzijTeSchuiven(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(BREEDTE);
}

test('de bovenbalk, de meldingen en de repetitiepagina passen op een smalle telefoon', async ({ page }) => {
  await zetTaalVast(page);
  await login(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  await page.setViewportSize({ width: BREEDTE, height: 640 });

  await page.goto('/rehearsals');
  await expect(page.getByRole('heading', { name: 'Repetities', level: 1 })).toBeVisible();
  await verwachtNietOpzijTeSchuiven(page);

  await verwachtBinnenBeeld(page.locator('.app-header .dark-mode-toggle'));
  await page.locator('.notification-bell-btn').click();
  await verwachtBinnenBeeld(page.locator('.notification-bell-dropdown'));
});

/** Pagina's met een brede tabel of knoppenrij, met iets waaraan je ziet dat ze geladen zijn. */
const PAGINAS: { pad: string; geladen: (page: Page) => Locator }[] = [
  { pad: '/users', geladen: (page) => page.getByText(E2E_LID_EMAIL) },
  { pad: '/loans', geladen: (page) => page.getByRole('heading', { name: 'Uitleningen', level: 1 }) },
  { pad: '/music-pieces', geladen: (page) => page.getByRole('heading', { name: 'Muziekstukken', level: 1 }) },
  { pad: '/profile', geladen: (page) => page.getByText('Huidige sessie').first() },
  { pad: '/availability', geladen: (page) => page.getByRole('button', { name: 'Vandaag' }) },
];

/** Dezelfde eis voor de rest; hier volstaat de titel om te weten dat de pagina er staat. */
const OVERIGE_PADEN = [
  '/attendance-analytics',
  '/audit-logs',
  '/changelog',
  '/concerts',
  `/concerts/${E2E_KAARTCONCERT_ID}/guest-list`,
  '/external-musicians',
  '/gdpr-admin',
  '/health',
  '/holiday-settings',
  '/instrument-assets',
  '/instrumenten',
  '/issues',
  '/kortingscodes',
  '/lists',
  '/my-music',
  '/my-tickets',
  '/occupancy',
  '/onboarding',
  '/outfits',
  '/payment-settings',
  '/pdf-tools',
  '/practice',
  '/privacy-settings',
  '/replacement-requests',
  '/season-planner',
  '/seating',
  '/settings',
  '/stage-designer',
  '/theme',
  '/ticket-sales',
  '/tickets/transfer',
  '/titles',
  '/uniforms',
  '/upload',
  '/voice-parts',
];

/** Zoveel tests verdelen de lijst, zodat ze naast elkaar kunnen lopen. */
const GROEPEN = 4;

test("pagina's met een brede tabel of knoppenrij passen op een smalle telefoon", async ({ page }) => {
  await zetTaalVast(page);
  await login(page, E2E_BEHEERDER_EMAIL, E2E_ADMIN_PASSWORD);
  await page.setViewportSize({ width: BREEDTE, height: 640 });

  for (const { pad, geladen } of PAGINAS) {
    await test.step(pad, async () => {
      await page.goto(pad);
      await expect(geladen(page)).toBeVisible();
      await verwachtNietOpzijTeSchuiven(page);
    });
  }

  // De knoppen aan het eind van een rij stonden als eerste buiten beeld.
  await page.goto('/users');
  await verwachtBinnenBeeld(page.getByRole('button', { name: /^Verwijderen: / }).first());
});

for (let groep = 0; groep < GROEPEN; groep++) {
  test(`de overige pagina's passen op een smalle telefoon (${groep + 1} van ${GROEPEN})`, async ({ page }) => {
    test.slow();
    await zetTaalVast(page);
    await login(page, E2E_BEHEERDER_EMAIL, E2E_ADMIN_PASSWORD);
    await page.setViewportSize({ width: BREEDTE, height: 640 });

    for (const pad of OVERIGE_PADEN.filter((_, i) => i % GROEPEN === groep)) {
      await test.step(pad, async () => {
        await page.goto(pad);
        await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        await verwachtNietOpzijTeSchuiven(page);
      });
    }
  });
}

test('de tabbladen van de concertpagina en het beheer van verenigingen passen op een smalle telefoon', async ({
  page,
}) => {
  await zetTaalVast(page);
  await login(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
  await page.setViewportSize({ width: BREEDTE, height: 640 });

  await page.goto('/concerts');
  await page.getByRole('button', { name: 'Poster', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Postergegevens' })).toBeVisible();
  await verwachtNietOpzijTeSchuiven(page);

  // Het testaccount is geen superbeheerder. Het gaat hier om de opmaak, dus
  // alleen dat ene antwoord wordt nagebootst.
  await page.route('**/api/multi-association/am-i-super-admin', (route) =>
    route.fulfill({ json: { isSuperAdmin: true } }),
  );
  await page.goto('/multi-association');
  await expect(page.getByRole('heading', { name: 'Verenigingen beheren', level: 1 })).toBeVisible();
  await verwachtNietOpzijTeSchuiven(page);
  await verwachtBinnenBeeld(page.getByRole('button', { name: 'Achtergrondtaken' }));
});
