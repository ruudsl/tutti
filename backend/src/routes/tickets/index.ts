/** De kaartverkoop, per onderwerp in een eigen bestand. */

import { Router } from 'express';
import { optionalAuth } from '../../middleware/auth';
import { requireModule } from '../../middleware/requireModule';
import bestellenRoutes from './bestellen';
import webhooksRoutes from './webhooks';
import overdragenRoutes from './overdragen';
import verkoopcijfersRoutes from './verkoopcijfers';
import kaartsoortenRoutes from './kaartsoorten';
import scannenRoutes from './scannen';
import intrekkenRoutes from './intrekken';

const router = Router();

// De kaartverkoop-module kan per vereniging uit staan. De guard staat hier en
// niet bij de mount in index.ts, omdat deze router aan /api hangt en paden
// bedient onder zowel /tickets als /concerts/:id/tickets; een prefix-guard bij
// de mount zou de helft missen.
//
// De paden staan er expliciet bij. Een kale router.use() zou namelijk ook
// verzoeken raken die deze router helemaal niet afhandelt maar er wel langs
// vallen - alles onder /api dat pas verderop in index.ts een route heeft. Die
// kregen dan een 404 zodra kaartverkoop uit stond.
//
// optionalAuth ervoor, zodat requireModule de vereniging kent. Verzoeken zonder
// token (de betaal-webhook, een bezoeker op de publieke bestelpagina) gaan er
// ongehinderd doorheen: een lopende betaling mag niet stukgaan doordat een
// beheerder de module uitzet.
const TICKET_PATHS = [
  '/tickets',
  '/ticket-types',
  '/concerts/:id/tickets',
  '/concerts/:id/ticket-types',
  '/concerts/:id/ticket-stats',
  '/concerts/:id/seats',
  '/concerts/:id/attendees',
];

router.use(TICKET_PATHS, optionalAuth, requireModule('ticketing'));

router.use(bestellenRoutes);
router.use(webhooksRoutes);
router.use(overdragenRoutes);
router.use(verkoopcijfersRoutes);
router.use(kaartsoortenRoutes);
router.use(scannenRoutes);
router.use(intrekkenRoutes);

export default router;
