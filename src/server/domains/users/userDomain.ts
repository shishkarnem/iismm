import { User } from './userTypes';
import {
  fetchAllUsersFromPg,
  insertRow,
  updateRow,
  deleteRow,
  normalizeUserId
} from '../../db/postgres';
import { BRAND_ASSETS, isDefaultBrandAvatarUrl, normalizeProTalkMediaUrl } from '../../../constants/proTalkStorage';

let userCache: User[] = [];
let usersById = new Map<string, User>();
let usersByEmail = new Map<string, User>();
let usersByTelegramId = new Map<number, User>();
let lastUserCacheSyncAt = 0;
const USER_CACHE_TTL_MS = 10_000;

function rebuildUserIndexes(users: User[]): void {
  const byId = new Map<string, User>();
  const byEmail = new Map<string, User>();
  const byTg = new Map<number, User>();
  for (const u of users) {
    if (u.id) byId.set(u.id, u);
    if (u.email) byEmail.set(u.email.trim().toLowerCase(), u);
    if (u.telegramId) byTg.set(Number(u.telegramId), u);
  }
  usersById = byId;
  usersByEmail = byEmail;
  usersByTelegramId = byTg;
  lastUserCacheSyncAt = Date.now();
}

export class UserDomain {
  public static getCachedUsers(): User[] {
    return userCache;
  }

  public static setCachedUsers(users: User[]): void {
    userCache = users;
    rebuildUserIndexes(users);
  }

  public static getUsers(forceRefresh = false): User[] {
    if (!forceRefresh && userCache.length > 0 && Date.now() - lastUserCacheSyncAt < USER_CACHE_TTL_MS) {
      return userCache;
    }
    const pgRows = fetchAllUsersFromPg();
    if (pgRows && pgRows.length > 0) {
      const users: User[] = pgRows.map((row) => {
        const telegramId = row.telegram_id ? Number(row.telegram_id) : undefined;
        let id = String(row.id || '').trim();
        if (!id && telegramId) {
          id = String(telegramId);
        }
        const email = row.email || undefined;
        const passwordHash = row.password_hash || undefined;
        const role = row.role || 'user';
        const rawUserAvatar = normalizeProTalkMediaUrl(row.user_avatar || (row as any).userAvatar || '');
        const rawPhotoUrl = normalizeProTalkMediaUrl(row.photo_url || '');
        const userAvatar = !isDefaultBrandAvatarUrl(rawUserAvatar) ? rawUserAvatar : undefined;
        const cleanPhotoUrl = !isDefaultBrandAvatarUrl(rawPhotoUrl) ? rawPhotoUrl : '';
        const finalPhoto = userAvatar || cleanPhotoUrl || BRAND_ASSETS.defaultMascotAvatar;

        return {
          id,
          email,
          passwordHash,
          role,
          telegramId,
          firstName: row.first_name || '',
          lastName: row.last_name || '',
          username: row.username || '',
          photoUrl: finalPhoto,
          avatarUrl: finalPhoto,
          userAvatar,
          user_avatar: userAvatar,
          bio: row.bio || '',
          isPremium: Boolean(Number(row.is_premium || 0)),
          is_premium: Number(row.is_premium || 0) ? 1 : 0,
          tgPhotoUniqueId: row.tg_photo_unique_id ? String(row.tg_photo_unique_id) : '',
          status: (row.status as any) || 'Активный',
          tariff: row.tariff || 'Старт',
          emailMarketingConsent: row.email_marketing_consent !== undefined && row.email_marketing_consent !== null
            ? Number(row.email_marketing_consent) !== 0
            : true,
          email_marketing_consent: row.email_marketing_consent !== undefined && row.email_marketing_consent !== null
            ? Number(row.email_marketing_consent)
            : 1,
          emailUnsubscribeToken: row.email_unsubscribe_token ? String(row.email_unsubscribe_token) : undefined,
          balance:
            row.balance_start !== undefined ||
            row.balance_ref !== undefined ||
            row.balance_tarif !== undefined ||
            row.balance_admin !== undefined ||
            row.balance_pay !== undefined
              ? Math.max(
                  0,
                  Number(row.balance_pay ?? 0) +
                    Number(row.balance_start ?? 0) +
                    Number(row.balance_ref ?? 0) +
                    Number(row.balance_tarif ?? 0) +
                    Number(row.balance_admin ?? 0)
                )
              : row.balance !== undefined && row.balance !== null
              ? Number(row.balance)
              : 0,
          referredBy: row.referred_by
            ? (isNaN(Number(row.referred_by)) ? String(row.referred_by) : Number(row.referred_by))
            : undefined,
          referralRewardBalance: Math.max(
            row.referral_reward_balance !== undefined && row.referral_reward_balance !== null
              ? Number(row.referral_reward_balance)
              : 0,
            (row as any).balance_ref !== undefined && (row as any).balance_ref !== null
              ? Number((row as any).balance_ref)
              : 0
          ),
          createdAt: row.created_at || new Date().toISOString()
        };
      });

      userCache = users;
      rebuildUserIndexes(users);
      return users;
    }

    return userCache;
  }

  public static getUserByEmail(email: string): User | undefined {
    const key = String(email || '').trim().toLowerCase();
    if (!key) return undefined;
    if (userCache.length === 0 || Date.now() - lastUserCacheSyncAt >= USER_CACHE_TTL_MS) {
      this.getUsers(true);
    }
    const hit = usersByEmail.get(key);
    if (hit) return hit;
    this.getUsers(true);
    return usersByEmail.get(key);
  }

  public static getUserByTelegramId(telegramId: number): User | undefined {
    const num = Number(telegramId);
    if (!Number.isFinite(num) || num <= 0) return undefined;
    if (userCache.length === 0 || Date.now() - lastUserCacheSyncAt >= USER_CACHE_TTL_MS) {
      this.getUsers(true);
    }
    const hit = usersByTelegramId.get(num);
    if (hit) return hit;
    this.getUsers(true);
    return usersByTelegramId.get(num);
  }

  public static getUserById(id: string): User | undefined {
    const cleanId = String(id || '').trim();
    if (!cleanId) return undefined;
    if (userCache.length === 0 || Date.now() - lastUserCacheSyncAt >= USER_CACHE_TTL_MS) {
      this.getUsers(true);
    }
    const hit = usersById.get(cleanId);
    if (hit) return hit;
    this.getUsers(true);
    return usersById.get(cleanId);
  }

  public static addUser(user: User, options?: { skipPgInsert?: boolean }): void {
    if (!user.id || user.id.length !== 11 || !/^\d{11}$/.test(user.id)) {
      user.id = String(Math.floor(10000000000 + Math.random() * 90000000000));
    }
    const users = this.getUsers();
    const existingIndex = users.findIndex(
      (u) => u.id === user.id || (user.telegramId && u.telegramId === user.telegramId)
    );
    if (existingIndex !== -1) {
      users[existingIndex] = { ...users[existingIndex], ...user };
    } else {
      users.push(user);
    }
    userCache = users;
    rebuildUserIndexes(users);

    if (!options?.skipPgInsert) {
      void insertRow('users', {
        id: user.id,
        email: user.email,
        password_hash: user.passwordHash,
        role: user.role,
        tariff: (user as any).tariff || 'Старт',
        telegram_id: user.telegramId,
        first_name: user.firstName,
        last_name: user.lastName,
        username: user.username,
        photo_url: !isDefaultBrandAvatarUrl(user.photoUrl) ? user.photoUrl : BRAND_ASSETS.defaultMascotAvatar,
        tg_photo_unique_id: user.tgPhotoUniqueId || user.tg_photo_unique_id || '',
        is_premium: user.isPremium || Number(user.is_premium || 0) === 1 ? 1 : 0,
        referred_by: user.referredBy ?? null,
        referral_reward_balance: user.referralRewardBalance ?? 0,
        balance: user.balance !== undefined ? user.balance : 0,
        email_marketing_consent: user.email_marketing_consent !== undefined
          ? Number(user.email_marketing_consent)
          : (user.emailMarketingConsent === false ? 0 : 1),
        email_unsubscribe_token: user.emailUnsubscribeToken || '',
        created_at: user.createdAt || new Date().toISOString()
      }).catch(() => null);
    }
  }

  public static updateUser(
    id: string,
    updated: Partial<User>,
    options?: { skipPgSync?: boolean }
  ): User {
    const users = this.getUsers();
    const canonicalId = normalizeUserId(id);
    const targetTg =
      updated.telegramId ||
      (!isNaN(Number(id)) && Number(id) < 10000000000 ? Number(id) : undefined);
    const index = users.findIndex(
      (u) =>
        u.id === id ||
        u.id === canonicalId ||
        (targetTg !== undefined && u.telegramId === targetTg) ||
        (!isNaN(Number(id)) && String(u.telegramId) === id)
    );
    let updatedUser: User;
    if (index !== -1) {
      users[index] = { ...users[index], ...updated };
      updatedUser = users[index];
    } else {
      updatedUser = {
        id: canonicalId,
        role: updated.role || 'user',
        createdAt: new Date().toISOString(),
        ...updated
      };
      users.push(updatedUser);
    }
    userCache = users;
    rebuildUserIndexes(users);

    if (!options?.skipPgSync) {
      const sqlRow: Record<string, any> = {};
      if (updatedUser.email !== undefined) sqlRow.email = updatedUser.email;
      if (updatedUser.passwordHash !== undefined) sqlRow.password_hash = updatedUser.passwordHash;
      if (updatedUser.role !== undefined) sqlRow.role = updatedUser.role;
      if (updatedUser.telegramId !== undefined) sqlRow.telegram_id = updatedUser.telegramId;
      if (updatedUser.firstName !== undefined) sqlRow.first_name = updatedUser.firstName;
      if (updatedUser.lastName !== undefined) sqlRow.last_name = updatedUser.lastName;
      if (updatedUser.username !== undefined) sqlRow.username = updatedUser.username;
      if (updatedUser.photoUrl !== undefined) {
        const normalizedPhoto = normalizeProTalkMediaUrl(updatedUser.photoUrl);
        sqlRow.photo_url = isDefaultBrandAvatarUrl(normalizedPhoto) ? BRAND_ASSETS.defaultMascotAvatar : normalizedPhoto;
      }
      if (updatedUser.userAvatar !== undefined || (updatedUser as any).user_avatar !== undefined) {
        const rawUA = updatedUser.userAvatar ?? (updatedUser as any).user_avatar ?? '';
        const normalizedUA = normalizeProTalkMediaUrl(rawUA);
        sqlRow.user_avatar = isDefaultBrandAvatarUrl(normalizedUA) ? '' : normalizedUA;
      }
      if (updated.balance !== undefined) sqlRow.balance = updated.balance;
      if (updatedUser.referredBy !== undefined) sqlRow.referred_by = updatedUser.referredBy;
      if (updatedUser.referralRewardBalance !== undefined) {
        sqlRow.referral_reward_balance = updatedUser.referralRewardBalance;
      }
      if (updatedUser.timezone !== undefined) sqlRow.timezone = updatedUser.timezone;
      if (updatedUser.bio !== undefined) sqlRow.bio = updatedUser.bio;
      if (updatedUser.is_premium !== undefined) {
        sqlRow.is_premium = Number(updatedUser.is_premium) ? 1 : 0;
      } else if (updatedUser.isPremium !== undefined) {
        sqlRow.is_premium = updatedUser.isPremium ? 1 : 0;
      }
      if (updatedUser.tgPhotoUniqueId !== undefined || updatedUser.tg_photo_unique_id !== undefined) {
        sqlRow.tg_photo_unique_id = updatedUser.tgPhotoUniqueId ?? updatedUser.tg_photo_unique_id ?? '';
      }
      if (updatedUser.email_marketing_consent !== undefined) {
        sqlRow.email_marketing_consent = Number(updatedUser.email_marketing_consent) ? 1 : 0;
      } else if (updatedUser.emailMarketingConsent !== undefined) {
        sqlRow.email_marketing_consent = updatedUser.emailMarketingConsent ? 1 : 0;
      }
      if (updatedUser.emailUnsubscribeToken !== undefined) {
        sqlRow.email_unsubscribe_token = updatedUser.emailUnsubscribeToken;
      }

      if (Object.keys(sqlRow).length > 0) {
        void updateRow('users', updatedUser.id, sqlRow).catch(() => null);
      }
    }

    return updatedUser;
  }

  public static deleteUser(id: string): void {
    const users = this.getUsers().filter((u) => u.id !== id);
    userCache = users;
    rebuildUserIndexes(users);
    void deleteRow('users', id).catch(() => null);
  }
}
