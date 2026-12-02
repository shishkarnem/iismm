import { Router } from 'express';
import { promoSelectionsCrudRouter } from '../promo-routes/promoSelectionsCrud';
import { promoSelectionsParticipantsRouter } from '../promo-routes/promoSelectionsParticipants';

export const promoSelectionsRouter = Router();
promoSelectionsRouter.use(promoSelectionsCrudRouter);
promoSelectionsRouter.use(promoSelectionsParticipantsRouter);
