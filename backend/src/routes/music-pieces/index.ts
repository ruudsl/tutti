/** De bladmuziek, per onderwerp in een eigen bestand. */

import { Router } from 'express';
import overzichtRoutes from './overzicht';
import titelgegevensRoutes from './titelgegevens';
import opnamesRoutes from './opnames';
import musicxmlRoutes from './musicxml';
import uploadenRoutes from './uploaden';
import samenRoutes from './samen';
import stukRoutes from './stuk';

const router = Router();

router.use(overzichtRoutes);
router.use(titelgegevensRoutes);
router.use(opnamesRoutes);
router.use(musicxmlRoutes);
router.use(uploadenRoutes);
router.use(samenRoutes);
router.use(stukRoutes);

export { ZIP_MAX_PER_BESTAND } from './uploaden';

export { ZIP_MAX_TOTAAL } from './uploaden';

export default router;
