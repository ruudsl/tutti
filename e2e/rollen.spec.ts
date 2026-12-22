/**
 * Flow: elke rol opent alles wat in zijn menu staat.
 *
 * Het menu belooft dat een pagina er voor jou is. De rollen staan alleen op
 * drie plekken: in het menu, op de route en in de backend. Lopen die uiteen,
 * dan opent de pagina wel en blijft een deel ervan leeg op een 403. De
 * beheerder mag alles en merkt het niet; de andere rollen wel.
 *
 * Draait in de "E2E Volledige Vereniging" uit de seed, waar elke module aan
 * staat. Geen van deze tests wijzigt iets.
 *
 *   DB_PATH=/tmp/harmonie-e2e/harmonie-e2e.db npm run seed:e2e --workspace=backend
 *   DB_PATH=/tmp/harmonie-e2e/harmonie-e2e.db npx playwright test
 */

import { test, expect } from '@playwright/test';
import {
  E2E_DIRIGENT_EMAIL,
  E2E_LID_EMAIL,
  E2E_MUZIEKCOMMISSIE_EMAIL,
  E2E_MUZIEKSTUK_TITEL,
  login,
  zetTaalVast,
} from './hulpfuncties';
import {
  ApiBewaking,
  leesMenu,
  loopMenuLangs,
  verwachtGeenFouten,
  verwachtPagina,
  type BekendeFout,
} from './paginabewaking';

/**
 * Per rol: wat er minstens in het menu moet staan, en welke fouten bekend zijn.
 *
 * `minstens` is geen lijst van te bezoeken pagina's - die komt uit het menu -
 * maar het vangnet eronder. Is het menu door een fout bijna leeg, dan zou de
 * test anders slagen omdat er niets te openen viel.
 */
const ROLLEN: { rol: string; email: string; minstens: string[]; nietInMenu: string[]; bekend: BekendeFout[] }[] = [
  {
    rol: 'muziekcommissie',
    email: E2E_MUZIEKCOMMISSIE_EMAIL,
    minstens: ['/', '/rehearsals', '/concerts', '/music-pieces', '/titles', '/lists', '/seating', '/ticket-sales'],
    nietInMenu: ['/users', '/settings'],
    bekend: [],
  },
  {
    rol: 'dirigent',
    email: E2E_DIRIGENT_EMAIL,
    minstens: ['/', '/rehearsals', '/concerts', '/seating', '/occupancy', '/attendance-analytics', '/projects'],
    nietInMenu: ['/users', '/settings', '/ticket-sales'],
    bekend: [],
  },
  {
    rol: 'lid',
    email: E2E_LID_EMAIL,
    minstens: ['/', '/my-music', '/rehearsals', '/availability', '/my-tickets', '/members', '/wiki'],
    nietInMenu: ['/users', '/settings', '/concerts', '/seating', '/music-pieces'],
    bekend: [],
  },
];

test.describe('Pagina’s per rol', () => {
  test.beforeEach(async ({ page }) => {
    await zetTaalVast(page, 'nl');
  });

  for (const { rol, email, minstens, nietInMenu, bekend } of ROLLEN) {
    test(`${rol}: elke pagina in het menu laadt zonder API-fouten`, async ({ page }) => {
      // Tientallen pagina's, en Vite bouwt elke pagina bij het eerste bezoek
      test.setTimeout(6 * 60 * 1000);
      for (const fout of bekend) {
        test.info().annotations.push({ type: 'bekende fout', description: `${fout.pagina}: ${fout.reden}` });
      }

      const bewaking = new ApiBewaking(page);
      await login(page, email);

      const paden = await leesMenu(page, bewaking, '/wiki');
      expect(paden).toEqual(expect.arrayContaining(minstens));
      for (const pad of nietInMenu) {
        expect(paden, `${pad} hoort niet in het menu van ${rol}`).not.toContain(pad);
      }

      await loopMenuLangs(page, bewaking, rol, paden, bekend);
    });
  }

  test('de muziekcommissie ziet het dashboard, de bibliotheek en de opstelling met leden erin', async ({ page }) => {
    const bewaking = new ApiBewaking(page);
    await login(page, E2E_MUZIEKCOMMISSIE_EMAIL);

    await bewaking.open('/');
    await verwachtPagina(page, bewaking, '/');
    await expect(page.getByRole('heading', { level: 1, name: 'Welkom, Mia!' })).toBeVisible();

    await bewaking.open('/music-pieces');
    await verwachtPagina(page, bewaking, '/music-pieces');
    await expect(page.getByRole('row').filter({ hasText: E2E_MUZIEKSTUK_TITEL })).toContainText('E2E Trompet');

    await bewaking.open('/seating');
    await verwachtPagina(page, bewaking, '/seating');
    // De tekening zet op elke stoel de voornaam van wie er zit
    const opstelling = page.locator('#main-content svg');
    for (const voornaam of ['Bea', 'Mia', 'Lies']) {
      await expect(opstelling.getByText(voornaam, { exact: true })).toBeVisible();
    }

    verwachtGeenFouten('muziekcommissie', bewaking.fouten);
  });
});
