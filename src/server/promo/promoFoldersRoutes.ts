import { Router } from 'express';
import { promoFoldersCrudRouter } from '../promo-routes/promoFoldersCrud';
import { promoFoldersLifecycleRouter } from '../promo-routes/promoFoldersLifecycle';
import { promoFoldersParticipantsRouter } from '../promo-routes/promoFoldersParticipants';

export const promoFoldersRouter = Router();
promoFoldersRouter.use(promoFoldersCrudRouter);
promoFoldersRouter.use(promoFoldersLifecycleRouter);
promoFoldersRouter.use(promoFoldersParticipantsRouter);
