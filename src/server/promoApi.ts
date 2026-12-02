import { Router } from 'express';
import { promoTemplatesAiRouter } from './promo/promoTemplatesAiRoutes';
import { promoFoldersRouter } from './promo/promoFoldersRoutes';
import { promoSelectionsRouter } from './promo/promoSelectionsRoutes';
import { formatMskDateTime, formatPubDate } from './promo/promoHelpers';

export const promoRouter = Router();

// Mount templates/AI BEFORE parameterized /:id routes so /promo-folders/templates matches first
promoRouter.use('/', promoTemplatesAiRouter);
promoRouter.use('/', promoFoldersRouter);
promoRouter.use('/', promoSelectionsRouter);

export { formatMskDateTime, formatPubDate };
