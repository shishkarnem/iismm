import { sendPrivateTelegramNotification } from '../telegram';
import { getUserByIdFromDb } from '../db/usersTable';
import { DB } from '../db';
import type { PgCloudDatabase as Database } from '../pg/cache/pgMemAdapter';
import { escapeTgHtml } from './balanceTelegramNotify';

const DEFAULT_ADMIN_TELEGRAM_ID = 169262990;

function resolveAdminTelegramId(): number {
  const fromEnv = Number(process.env.ADMIN_TELEGRAM_ID || '');
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_ADMIN_TELEGRAM_ID;
}

function formatMskTimestamp(iso?: string): string {
  try {
    const dt = iso ? new Date(iso) : new Date();
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }).format(dt) + ' МСК';
  } catch {
    return new Date().toISOString();
  }
}

export interface AdminNewUserAlertPayload {
  source: string;
  userId: string;
  telegramId?: number | string | null;
  firstName?: string | null;
  lastName?: string | null;
  username?: string | null;
  email?: string | null;
  phone?: string | null;
  tariff?: string | null;
  balance?: number | null;
  isPremium?: boolean | number | null;
  languageCode?: string | null;
  referredBy?: string | number | null;
  referrerName?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  emailMarketingConsent?: boolean | number | null;
  createdAt?: string | null;
}

export async function notifyAdminNewUserRegistered(payload: AdminNewUserAlertPayload): Promise<boolean> {
  try {
    const adminTgId = resolveAdminTelegramId();
    const fullName = [payload.firstName, payload.lastName].filter(Boolean).join(' ').trim() || 'Не указано';
    const rawHandle = String(payload.username || '').trim();
    const cleanHandle = rawHandle ? (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`) : '';
    const tgIdNum = Number(payload.telegramId || 0);
    const tgLink = tgIdNum > 0 ? `<a href="tg://user?id=${tgIdNum}">${tgIdNum}</a>` : 'не привязан';

    const details: string[] = [
      `<b>👤 Пользователь:</b> ${escapeTgHtml(fullName)}${cleanHandle ? ` (${escapeTgHtml(cleanHandle)})` : ''}`,
      `<b>🆔 ID в системе:</b> <code>${escapeTgHtml(payload.userId)}</code>`,
      `<b>✈️ Telegram ID:</b> ${tgLink}`,
      `<b>📍 Источник:</b> ${escapeTgHtml(payload.source || 'Платформа')}`
    ];

    if (payload.email) details.push(`<b>📧 Email:</b> <code>${escapeTgHtml(payload.email)}</code>`);
    if (payload.phone) details.push(`<b>📱 Телефон:</b> <code>${escapeTgHtml(payload.phone)}</code>`);
    if (payload.tariff) details.push(`<b>💎 Тариф:</b> ${escapeTgHtml(payload.tariff)}`);
    if (payload.balance !== undefined && payload.balance !== null) {
      details.push(`<b>💰 Стартовый баланс:</b> ${escapeTgHtml(String(Math.round(Number(payload.balance) || 0)))} Иирок`);
    }
    if (payload.isPremium) details.push(`<b>⭐ Telegram Premium:</b> Да`);
    if (payload.languageCode) details.push(`<b>🌐 Язык:</b> ${escapeTgHtml(payload.languageCode)}`);
    if (payload.emailMarketingConsent !== undefined && payload.emailMarketingConsent !== null) {
      details.push(`<b>📨 Согласие на рассылки:</b> ${payload.emailMarketingConsent ? 'Да' : 'Нет'}`);
    }
    if (payload.referredBy) {
      const refText = payload.referrerName
        ? `${escapeTgHtml(payload.referrerName)} (<code>${escapeTgHtml(payload.referredBy)}</code>)`
        : `<code>${escapeTgHtml(payload.referredBy)}</code>`;
      details.push(`<b>🤝 Пригласил:</b> ${refText}`);
    }
    const utmParts = [
      payload.utmSource ? `src=${payload.utmSource}` : '',
      payload.utmMedium ? `med=${payload.utmMedium}` : '',
      payload.utmCampaign ? `cmp=${payload.utmCampaign}` : ''
    ].filter(Boolean);
    if (utmParts.length > 0) {
      details.push(`<b>📊 Utm:</b> <code>${escapeTgHtml(utmParts.join(', '))}</code>`);
    }
    details.push(`<b>🕒 Время:</b> ${escapeTgHtml(formatMskTimestamp(payload.createdAt || undefined))}`);

    const htmlMessage = [
      `🎉 <b>Новая регистрация в ИИ SMM</b>`,
      `<blockquote>${details.join('\n')}</blockquote>`
    ].join('\n\n');

    return await sendPrivateTelegramNotification(adminTgId, htmlMessage, undefined, {
      userId: String(adminTgId),
      category: 'system',
      type: 'admin_new_user',
      title: 'Новая регистрация',
      bypassPreferences: true,
      dedupKey: `admin_reg:${payload.userId}`,
      dedupWindowMs: 10 * 60 * 1000
    });
  } catch (err: any) {
    console.warn('[AdminTelegramAlerts] Failed to send registration alert:', err?.message || err);
    return false;
  }
}

export interface AdminPaymentAlertPayload {
  paymentMethod: 'robokassa' | 'balance_tariff';
  userId: string;
  amountRub?: number | null;
  iirkyAmount?: number | null;
  paymentType: 'tariff' | 'topup';
  tariffName?: string | null;
  periodMonths?: number | null;
  invId?: number | string | null;
  domain?: string | null;
  isRecurring?: boolean;
  newBalance?: number | null;
  description?: string | null;
  paidAt?: string | null;
}

export async function notifyAdminPaymentReceived(
  db: Database | null | undefined,
  payload: AdminPaymentAlertPayload
): Promise<boolean> {
  try {
    const adminTgId = resolveAdminTelegramId();
    const cleanUid = String(payload.userId || '').trim();
    const dbUser = db && cleanUid ? getUserByIdFromDb(db, cleanUid) : null;
    const memUser = cleanUid ? DB.getUserById(cleanUid) : undefined;

    const fullName = [
      dbUser?.first_name || memUser?.firstName || '',
      dbUser?.last_name || memUser?.lastName || ''
    ]
      .filter(Boolean)
      .join(' ')
      .trim() || 'Не указано';
    const rawHandle = String(dbUser?.username || memUser?.username || '').trim();
    const cleanHandle = rawHandle ? (rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`) : '';
    const email = String(dbUser?.email || memUser?.email || '').trim();
    const phone = String(dbUser?.phone || (memUser as any)?.phone || '').trim();
    const tgIdNum = Number(dbUser?.telegram_id || memUser?.telegramId || 0);
    const tgLink = tgIdNum > 0 ? `<a href="tg://user?id=${tgIdNum}">${tgIdNum}</a>` : 'не привязан';

    const header =
      payload.paymentMethod === 'robokassa'
        ? payload.paymentType === 'tariff'
          ? '💳 <b>Оплата тарифа через Робокассу</b>'
          : '💰 <b>Пополнение баланса через Робокассу</b>'
        : '💎 <b>Подключение тарифа с баланса</b>';

    const lines: string[] = [
      `<b>👤 Клиент:</b> ${escapeTgHtml(fullName)}${cleanHandle ? ` (${escapeTgHtml(cleanHandle)})` : ''}`,
      `<b>🆔 ID в системе:</b> <code>${escapeTgHtml(cleanUid)}</code>`,
      `<b>✈️ Telegram ID:</b> ${tgLink}`
    ];

    if (email) lines.push(`<b>📧 Email:</b> <code>${escapeTgHtml(email)}</code>`);
    if (phone) lines.push(`<b>📱 Телефон:</b> <code>${escapeTgHtml(phone)}</code>`);
    if (payload.amountRub !== undefined && payload.amountRub !== null) {
      lines.push(`<b>💵 Сумма:</b> <b>${escapeTgHtml(Number(payload.amountRub).toFixed(2))} ₽</b>`);
    }
    if (payload.tariffName) {
      const periodText = payload.periodMonths ? ` (${payload.periodMonths} мес.)` : '';
      lines.push(`<b>📦 Тариф:</b> «${escapeTgHtml(payload.tariffName)}»${escapeTgHtml(periodText)}`);
    }
    if (payload.iirkyAmount !== undefined && payload.iirkyAmount !== null && Number(payload.iirkyAmount) !== 0) {
      lines.push(`<b>✨ Начислено Иирок:</b> ${escapeTgHtml(String(Math.round(Number(payload.iirkyAmount))))}`);
    }
    if (payload.newBalance !== undefined && payload.newBalance !== null && Number.isFinite(Number(payload.newBalance))) {
      lines.push(`<b>🏦 Новый баланс:</b> ${escapeTgHtml(String(Math.round(Number(payload.newBalance))))} Иирок`);
    }
    if (payload.invId) lines.push(`<b>🧾 Номер счёта:</b> <code>#${escapeTgHtml(payload.invId)}</code>`);
    if (payload.domain) lines.push(`<b>🌐 Домен:</b> <code>${escapeTgHtml(payload.domain)}</code>`);
    if (payload.isRecurring) lines.push(`<b>🔁 Автопродление:</b> Да`);
    if (payload.description) lines.push(`<b>📝 Детали:</b> ${escapeTgHtml(payload.description)}`);
    lines.push(`<b>🕒 Время:</b> ${escapeTgHtml(formatMskTimestamp(payload.paidAt || undefined))}`);

    const htmlMessage = [header, `<blockquote>${lines.join('\n')}</blockquote>`].join('\n\n');

    return await sendPrivateTelegramNotification(adminTgId, htmlMessage, undefined, {
      userId: String(adminTgId),
      category: 'balance',
      type: 'admin_payment',
      title: 'Новая оплата',
      bypassPreferences: true,
      dedupKey: payload.invId ? `admin_pay:${payload.invId}` : undefined,
      dedupWindowMs: 10 * 60 * 1000
    });
  } catch (err: any) {
    console.warn('[AdminTelegramAlerts] Failed to send payment alert:', err?.message || err);
    return false;
  }
}
