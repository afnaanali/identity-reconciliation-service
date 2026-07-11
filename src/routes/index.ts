import { Router } from 'express';
import identifyRouter from './identify';

const router = Router();

// Mount identify routes under the root level of the api router
router.use(identifyRouter);

export default router;
