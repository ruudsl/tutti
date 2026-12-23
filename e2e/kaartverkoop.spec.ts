/**
 * Flow: een kaartje kopen.
 *
 * Het enige scherm waar iemand van buiten de vereniging iets doet, zonder
 * account en met zijn eigen geld. Hapert hier iets, dan hoort de vereniging het
 * pas aan de deur, van iemand zonder kaartje.
 *
 * De bestelling gaat met een kortingscode van honderd procent. Die is meteen
 * betaald (services/kortingscodes.ts), dus er komt geen betaaldienst aan te
 * pas. De testbetaling is geen alternatief: die mag alleen een beheerder
 * afronden.
 *
 *   DB_PATH=/tmp/harmonie-e2e/harmonie-e2e.db npm run seed:e2e --workspace=backend
 *   DB_PATH=/tmp/harmonie-e2e/harmonie-e2e.db npx playwright test
 */

import { test, expect, type Page } from '@playwright/test';
import {
  E2E_ADMIN_EMAIL,
  E2E_BEHEERDER_EMAIL,
  E2E_CONCERT_ZONDER_VERKOOP_ID,
  E2E_KAARTCONCERT_ID,
  E2E_KAARTCONCERT_NAAM,
  E2E_KAARTSOORT_NAAM,
  E2E_KORTINGSCODE,
  login,
  zetTaalVast,
} from './hulpfuncties';

const KOPER_NAAM = 'Kim Koper';

/**
 * Een adres dat alleen bij deze bestelling hoort.
 *
 * De andere tests ruimen vooraf op, maar een bestelling is niet te verwijderen.
 * Met een vast adres zou de beheerder na een tweede ronde twee regels zien en
 * wist de test niet welke de zijne is.
 */
function nieuwKoperAdres(): string {
  return `koper-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
}

/** Bestel als bezoeker twee kaarten met de kortingscode; tot en met de verzendknop. */
async function bestelTweeKaarten(page: Page, email: string): Promise<void> {
  await page.goto(`/tickets/${E2E_KAARTCONCERT_ID}`);
  await expect(page.getByRole('heading', { level: 1, name: E2E_KAARTCONCERT_NAAM })).toBeVisible();

  const kaartsoort = page
    .locator('.card')
    .filter({ has: page.getByRole('heading', { name: E2E_KAARTSOORT_NAAM, exact: true }) });
  await expect(kaartsoort).toContainText('EUR 12.50');
  await kaartsoort.getByRole('button', { name: '+', exact: true }).click();
  await kaartsoort.getByRole('button', { name: '+', exact: true }).click();
  await expect(page.getByText(`2x ${E2E_KAARTSOORT_NAAM}`)).toBeVisible();
  await page.getByRole('button', { name: 'Naar afrekenen' }).click();

  await page.getByLabel('Naam *').fill(KOPER_NAAM);
  await page.getByLabel('E-mail *').fill(email);
  await page.getByLabel('Kortingscode').fill(E2E_KORTINGSCODE);
  await page.getByRole('button', { name: 'Toepassen' }).click();
  await expect(page.getByText(`Korting (${E2E_KORTINGSCODE})`)).toBeVisible();
  await expect(page.getByText('- EUR 25.00')).toBeVisible();
  await expect(page.getByText('EUR 0.00', { exact: true })).toBeVisible();

  const antwoord = page.waitForResponse((r) => r.url().endsWith(`/concerts/${E2E_KAARTCONCERT_ID}/tickets/order`));
  await page.getByRole('button', { name: 'Bestelling plaatsen' }).click();
  expect((await antwoord).status()).toBe(201);
}

test.describe('Een kaartje kopen', () => {
  test.beforeEach(async ({ page }) => {
    await zetTaalVast(page, 'nl');
  });

  test('een bezoeker zonder account bestelt twee kaarten en de beheerder ziet de bestelling', async ({
    page,
    browser,
  }) => {
    const email = nieuwKoperAdres();
    await bestelTweeKaarten(page, email);
    await expect(page.getByText('Betaling geslaagd!').first()).toBeVisible();

    // De beheerder kijkt in zijn eigen browser: de koper mag door het
    // inloggen van een ander niet ineens een account hebben.
    const beheer = await browser.newContext();
    try {
      const beheerpagina = await beheer.newPage();
      await zetTaalVast(beheerpagina, 'nl');
      await login(beheerpagina, E2E_BEHEERDER_EMAIL);
      await beheerpagina.goto('/ticket-sales');

      const regel = beheerpagina.getByRole('row').filter({ hasText: email });
      await expect(regel).toHaveCount(1);
      await expect(regel).toContainText(KOPER_NAAM);
      await expect(regel).toContainText(E2E_KAARTCONCERT_NAAM);
      await expect(regel).toContainText('Betaald');
      await expect(regel.getByRole('cell', { name: '2', exact: true })).toBeVisible();
      await expect(regel.getByRole('cell', { name: /^€\s?0,00$/ })).toBeVisible();
    } finally {
      await beheer.close();
    }
  });

  test('de koper ziet na het bestellen zijn bestelling, ook als hij de pagina later opent', async ({ page }) => {
    await bestelTweeKaarten(page, nieuwKoperAdres());

    // Hetzelfde adres als waar een betaaldienst de koper naar terugstuurt.
    // Zonder account kwam hij daar op het inlogscherm uit.
    await page.waitForURL(/\/tickets\/orders\/[^/]+$/);
    for (const ronde of ['meteen', 'na herladen']) {
      await expect(page.getByRole('heading', { level: 1, name: 'Bestelling voltooid!' }), ronde).toBeVisible();
      await expect(page.getByText('Bestelnummer')).toBeVisible();
      await expect(page.getByText(`2x ${E2E_KAARTSOORT_NAAM}`)).toBeVisible();
      await expect(page.getByAltText('QR Code')).toHaveCount(2);
      await page.reload();
    }
  });
});

test.describe('Kaartverkoop uitgezet', () => {
  test.beforeEach(async ({ page }) => {
    await zetTaalVast(page, 'nl');
  });

  test('de beheerder heeft geen verkoop in zijn menu en komt niet op de pagina’s', async ({ page }) => {
    await login(page, E2E_ADMIN_EMAIL);

    // Agenda openklappen, waar de verkoop anders in zou staan
    await page.goto('/concerts');
    const zijbalk = page.locator('.app-sidebar');
    await expect(zijbalk.getByRole('link', { name: 'Concerten' })).toBeVisible();
    for (const pad of ['/ticket-sales', '/kortingscodes', '/ticket-scanner', '/my-tickets']) {
      await expect(zijbalk.locator(`a[href="${pad}"]`)).toHaveCount(0);
    }

    await page.goto('/ticket-sales');
    await expect(page.getByRole('heading', { level: 1, name: /Welkom/ })).toBeVisible();

    await page.goto(`/tickets/${E2E_CONCERT_ZONDER_VERKOOP_ID}`);
    await expect(page.getByRole('heading', { name: 'Concert niet gevonden' })).toBeVisible();
  });

  test('een bezoeker kan geen kaarten kopen', async ({ page }) => {
    await page.goto(`/tickets/${E2E_CONCERT_ZONDER_VERKOOP_ID}`);
    await expect(page.getByRole('heading', { name: 'Concert niet gevonden' }).first()).toBeVisible();
    await expect(page.locator('.public-ticket-page .spinner')).toHaveCount(0);

    await expect(page.getByRole('button', { name: 'Naar afrekenen' })).toHaveCount(0);
  });
});
