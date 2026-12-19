import { getSyncPgDB, savePgDB } from '../db/postgres';
import { syncMonitoredChannelFromDbChannel } from '../crosspost/monitoredChannelsService';

function normUserHandle(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^-?\d+$/.test(s)) return s;
  return s.replace(/^@+/, '').toLowerCase();
}

/**
 * Synchronizes real channel stats (subscribersCount, name, username, photoUrl, telegramId)
 * across promo folders, promo selections, and parser monitored channels.
 */
export async function syncChannelStatsAcrossTables(channel: {
  id?: string;
  userId?: string;
  name?: string;
  username?: string;
  telegramId?: string;
  subscribersCount?: number;
  photoUrl?: string;
  isActive?: boolean;
}): Promise<void> {
  const db = getSyncPgDB();
  const hasSubs =
    typeof channel?.subscribersCount === 'number' &&
    Number.isFinite(channel.subscribersCount) &&
    channel.subscribersCount >= 0;

  if (db) {
    try {
      const chId = String(channel?.id || '').trim();
      const chTgId = String(channel?.telegramId || '').trim();
      const chUsername = String(channel?.username || '').trim();
      const handle = normUserHandle(chUsername);
      const handleWithAt = handle && !/^-?\d+$/.test(handle) ? `@${handle}` : handle;
      const cleanName = String(channel?.name || '').trim();
      const cleanPhoto = String(channel?.photoUrl || '').trim();

      const subs = hasSubs ? Number(channel.subscribersCount) : null;

      if (chId || handle) {
        const matchFolderRows = db.exec(
          'SELECT id, channel_id, channel_username FROM promo_folder_participants'
        );
        const rows = matchFolderRows?.[0]?.values || [];
        for (const r of rows) {
          const pid = String(r[0] || '');
          const pChanId = String(r[1] || '').trim();
          const pUser = normUserHandle(String(r[2] || ''));
          const matches =
            (chId && pChanId === chId) ||
            (chTgId && pChanId === chTgId) ||
            (handle && pUser && pUser === handle);
          if (!matches || !pid) continue;

          if (subs !== null) {
            db.run(
              `UPDATE promo_folder_participants
               SET subscribers_count = ?,
                   channel_name = CASE WHEN ? <> '' THEN ? ELSE channel_name END,
                   channel_username = CASE WHEN ? <> '' THEN ? ELSE channel_username END,
                   avatar_url = CASE WHEN ? <> '' THEN ? ELSE avatar_url END,
                   bot_verified = CASE WHEN ? = 1 THEN 1 ELSE bot_verified END
               WHERE id = ?`,
              [
                subs,
                cleanName,
                cleanName,
                handleWithAt,
                handleWithAt,
                cleanPhoto,
                cleanPhoto,
                channel.isActive ? 1 : 0,
                pid
              ]
            );
          } else {
            db.run(
              `UPDATE promo_folder_participants
               SET channel_name = CASE WHEN ? <> '' THEN ? ELSE channel_name END,
                   channel_username = CASE WHEN ? <> '' THEN ? ELSE channel_username END,
                   avatar_url = CASE WHEN ? <> '' THEN ? ELSE avatar_url END,
                   bot_verified = CASE WHEN ? = 1 THEN 1 ELSE bot_verified END
               WHERE id = ?`,
              [
                cleanName,
                cleanName,
                handleWithAt,
                handleWithAt,
                cleanPhoto,
                cleanPhoto,
                channel.isActive ? 1 : 0,
                pid
              ]
            );
          }
        }

        const matchSelRows = db.exec(
          'SELECT id, channel_id, channel_username FROM promo_selection_channels'
        );
        const selRows = matchSelRows?.[0]?.values || [];
        for (const r of selRows) {
          const sid = String(r[0] || '');
          const sChanId = String(r[1] || '').trim();
          const sUser = normUserHandle(String(r[2] || ''));
          const matches =
            (chId && sChanId === chId) ||
            (chTgId && sChanId === chTgId) ||
            (handle && sUser && sUser === handle);
          if (!matches || !sid) continue;

          if (subs !== null) {
            db.run(
              `UPDATE promo_selection_channels
               SET subscribers_initial = ?,
                   subscribers_final = ?,
                   channel_name = CASE WHEN ? <> '' THEN ? ELSE channel_name END,
                   channel_username = CASE WHEN ? <> '' THEN ? ELSE channel_username END,
                   channel_avatar_url = CASE WHEN ? <> '' THEN ? ELSE channel_avatar_url END,
                   bot_verified = CASE WHEN ? = 1 THEN 1 ELSE bot_verified END
               WHERE id = ?`,
              [
                subs,
                subs,
                cleanName,
                cleanName,
                handleWithAt,
                handleWithAt,
                cleanPhoto,
                cleanPhoto,
                channel.isActive ? 1 : 0,
                sid
              ]
            );
          } else {
            db.run(
              `UPDATE promo_selection_channels
               SET channel_name = CASE WHEN ? <> '' THEN ? ELSE channel_name END,
                   channel_username = CASE WHEN ? <> '' THEN ? ELSE channel_username END,
                   channel_avatar_url = CASE WHEN ? <> '' THEN ? ELSE channel_avatar_url END,
                   bot_verified = CASE WHEN ? = 1 THEN 1 ELSE bot_verified END
               WHERE id = ?`,
              [
                cleanName,
                cleanName,
                handleWithAt,
                handleWithAt,
                cleanPhoto,
                cleanPhoto,
                channel.isActive ? 1 : 0,
                sid
              ]
            );
          }
        }
      }

      savePgDB();
    } catch (err) {
      console.warn('[ChannelStatsSync] Warning syncing folder/selection stats:', err);
    }
  }

  try {
    await syncMonitoredChannelFromDbChannel(channel);
  } catch {}
}
