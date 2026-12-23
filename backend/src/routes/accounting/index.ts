/** De boekhouding, per onderwerp in een eigen bestand. */

import { Router } from 'express';
import boekjarenRoutes from './boekjaren';
import rekeningenRoutes from './rekeningen';
import contributiesoortenRoutes from './contributiesoorten';
import facturenRoutes from './facturen';
import rapportenRoutes from './rapporten';
import sepaRoutes from './sepa';
import boekingenRoutes from './boekingen';
import bankafschriftenRoutes from './bankafschriften';
import relatiesRoutes from './relaties';
import kostenplaatsenRoutes from './kostenplaatsen';
import begrotingenRoutes from './begrotingen';
import exportRoutes from './export';

const router = Router();

router.use(boekjarenRoutes);
router.use(rekeningenRoutes);
router.use(contributiesoortenRoutes);
router.use(facturenRoutes);
router.use(rapportenRoutes);
router.use(sepaRoutes);
router.use(boekingenRoutes);
router.use(bankafschriftenRoutes);
router.use(relatiesRoutes);
router.use(kostenplaatsenRoutes);
router.use(begrotingenRoutes);
router.use(exportRoutes);

export default router;
