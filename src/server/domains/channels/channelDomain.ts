import { Channel } from './channelTypes';
import {
  cleanupUnownedDefaultChannelsInPosts,
  getUserAllowedChannelsFromDb
} from '../../channels/userAllowedChannels';
import {
  deleteRow,
  getSyncPgDB,
  insertRow,
  normalizeUserId,
  savePgDB,
  updateRow
} from '../../db/postgres';

let channelsCache: Channel[] = [];

export class ChannelDomain {
  public static getCachedChannels(): Channel[] {
    return channelsCache;
  }

  public static setCachedChannels(channels: Channel[]): void {
    channelsCache = channels;
  }

  public static getChannels(userId?: string): Channel[] {
    cleanupUnownedDefaultChannelsInPosts();
    if (userId && String(userId).trim()) {
      const userChannels = getUserAllowedChannelsFromDb(userId) as Channel[];
      for (const ch of userChannels) {
        const idx = channelsCache.findIndex((c) => c.id === ch.id);
        if (idx !== -1) channelsCache[idx] = ch;
        else channelsCache.push(ch);
      }
      return userChannels;
    }
    const allChannels = getUserAllowedChannelsFromDb() as Channel[];
    if (allChannels.length > 0) {
      channelsCache = allChannels;
    }
    return allChannels;
  }

  public static addChannel(channel: Omit<Channel, 'id'>): Channel {
    const canonicalUserId = normalizeUserId(channel.userId);
    const createdAt = new Date().toISOString();
    const newChannel: Channel = {
      name: channel.name || '',
      username: channel.username || '',
      isActive: channel.isActive !== undefined ? channel.isActive : true,
      ...channel,
      userId: canonicalUserId,
      id: 'ch_' + Math.random().toString(36).substring(2, 11)
    };
    channelsCache = [...channelsCache.filter((c) => c.id !== newChannel.id), newChannel];

    const db = getSyncPgDB();
    if (db) {
      try {
        db.run(
          `INSERT INTO channels (
            id, user_id, name, username, telegram_id, is_active,
            subscribers_count, invite_link, description, photo_url, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newChannel.id,
            canonicalUserId,
            newChannel.name,
            newChannel.username,
            newChannel.telegramId || '',
            newChannel.isActive ? 1 : 0,
            Number(newChannel.subscribersCount || 0),
            newChannel.inviteLink || '',
            newChannel.description || '',
            newChannel.photoUrl || '',
            createdAt
          ]
        );
        savePgDB();
        return newChannel;
      } catch (err) {
        console.warn('[ChannelDomain.addChannel] pg-mem insert fallback:', err);
      }
    }

    void insertRow('channels', {
      id: newChannel.id,
      user_id: canonicalUserId,
      name: newChannel.name,
      username: newChannel.username,
      telegram_id: newChannel.telegramId || '',
      is_active: newChannel.isActive ? 1 : 0,
      subscribers_count: Number(newChannel.subscribersCount || 0),
      invite_link: newChannel.inviteLink || '',
      description: newChannel.description || '',
      photo_url: newChannel.photoUrl || '',
      created_at: createdAt
    }).catch(() => null);

    return newChannel;
  }

  public static updateChannel(id: string, updated: Partial<Channel>): Channel {
    let index = channelsCache.findIndex((c) => c.id === id);
    let existing: Channel | undefined = index !== -1 ? channelsCache[index] : undefined;

    if (!existing) {
      const dbChannels = getUserAllowedChannelsFromDb() as Channel[];
      if (dbChannels.length > 0) {
        channelsCache = dbChannels;
        index = channelsCache.findIndex((c) => c.id === id);
        existing = index !== -1 ? channelsCache[index] : undefined;
      }
    }

    if (!existing) {
      const db = getSyncPgDB();
      if (db) {
        try {
          const res = db.exec('SELECT * FROM channels WHERE id = ? LIMIT 1', [id]);
          if (res?.[0]?.values?.[0]) {
            const cols = res[0].columns;
            const vals = res[0].values[0];
            const row: Record<string, any> = {};
            cols.forEach((col, i) => {
              row[col] = vals[i];
            });
            existing = {
              id: String(row.id),
              userId: normalizeUserId(row.user_id || ''),
              name: String(row.name || ''),
              username: String(row.username || ''),
              telegramId: row.telegram_id ? String(row.telegram_id) : '',
              isActive: row.is_active === 1 || row.is_active === true,
              subscribersCount: Number(row.subscribers_count || 0),
              inviteLink: String(row.invite_link || ''),
              description: String(row.description || ''),
              photoUrl: String(row.photo_url || '')
            };
          }
        } catch {}
      }
    }

    if (!existing) {
      throw new Error('Channel not found');
    }

    const patch: Partial<Channel> = { ...updated };
    if (patch.userId) {
      patch.userId = normalizeUserId(patch.userId);
    }
    if (
      patch.subscribersCount === undefined ||
      patch.subscribersCount === null ||
      !Number.isFinite(Number(patch.subscribersCount))
    ) {
      patch.subscribersCount = existing.subscribersCount ?? 0;
    } else {
      patch.subscribersCount = Number(patch.subscribersCount);
    }

    const merged: Channel = { ...existing, ...patch, id };
    const canonicalUserId = normalizeUserId(merged.userId);
    merged.userId = canonicalUserId;

    if (index !== -1) {
      channelsCache[index] = merged;
    } else {
      channelsCache.push(merged);
    }

    const db = getSyncPgDB();
    if (db) {
      try {
        db.run(
          `UPDATE channels
           SET user_id = ?, name = ?, username = ?, telegram_id = ?, is_active = ?,
               subscribers_count = ?, invite_link = ?, description = ?, photo_url = ?
           WHERE id = ?`,
          [
            canonicalUserId,
            merged.name || '',
            merged.username || '',
            merged.telegramId || '',
            merged.isActive ? 1 : 0,
            Number(merged.subscribersCount || 0),
            merged.inviteLink || '',
            merged.description || '',
            merged.photoUrl || '',
            id
          ]
        );
        savePgDB();
        return merged;
      } catch (err) {
        console.warn('[ChannelDomain.updateChannel] pg-mem update fallback:', err);
      }
    }

    void updateRow('channels', id, {
      user_id: canonicalUserId,
      name: merged.name,
      username: merged.username,
      telegram_id: merged.telegramId || '',
      is_active: merged.isActive ? 1 : 0,
      subscribers_count: Number(merged.subscribersCount || 0),
      invite_link: merged.inviteLink || '',
      description: merged.description || '',
      photo_url: merged.photoUrl || ''
    }).catch(() => null);

    return merged;
  }

  public static deleteChannel(id: string): void {
    channelsCache = channelsCache.filter((c) => c.id !== id);
    const db = getSyncPgDB();
    if (db) {
      try {
        db.run('DELETE FROM channels WHERE id = ?', [id]);
        savePgDB();
        return;
      } catch (err) {
        console.warn('[ChannelDomain.deleteChannel] pg-mem delete fallback:', err);
      }
    }
    void deleteRow('channels', id).catch(() => null);
  }
}
