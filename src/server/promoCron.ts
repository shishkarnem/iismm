import { processPromoSelections } from './promo-cron/promoSelectionsWorker';
import { processPromoFolders } from './promo-cron/promoFoldersWorker';

export { buildUnifiedSelectionText, buildUnifiedFolderText } from './promo-cron/promoPostBuilders';

// Re-entrancy mutex so overlapping 30s cron ticks never process promos simultaneously
let isPromoCronRunning = false;

export async function processDuePromoFoldersAndSelections(db: any) {
  if (isPromoCronRunning) {
    return;
  }
  isPromoCronRunning = true;
  try {
    const now = new Date();
    const nowIso = now.toISOString();

    try {
      await processPromoSelections(db, now, nowIso);
    } catch (selErr) {
      console.error('[Cron Worker] Error processing promo selections:', selErr);
    }

    try {
      await processPromoFolders(db, now, nowIso);
    } catch (fldErr) {
      console.error('[Cron Worker] Error processing promo folders:', fldErr);
    }
  } finally {
    isPromoCronRunning = false;
  }
}
