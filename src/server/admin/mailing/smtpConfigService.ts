import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { getPgDB, getSyncPgDB, pgQuery, refreshTableCacheFromCloud, savePgDB } from '../../db/postgres';

export const SMTP_SETTING_KEY = 'smtp_config';
export const COLD_SMTP_SETTING_KEY = 'cold_smtp_config';

export interface DbSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
  defaultTelegramBatchSize: number;
  defaultTelegramDelayMs: number;
  defaultEmailBatchSize: number;
  defaultEmailDelayMs: number;
  updatedAt?: string;
}

export interface SafeSmtpConfigView extends Omit<DbSmtpConfig, 'pass'> {
  hasPassword: boolean;
  passwordHint: string;
}

function parseFromHeader(rawFrom?: string): { fromName: string; fromEmail: string } {
  const s = String(rawFrom || '').trim();
  const m = s.match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
  if (m) {
    return { fromName: m[1].trim(), fromEmail: m[2].trim() };
  }
  if (s.includes('@')) {
    return { fromName: 'ИИSMM', fromEmail: s };
  }
  return { fromName: 'ИИSMM', fromEmail: 'info@arenda-ropa.com' };
}

function cleanEnvVal(v?: string): string {
  return String(v || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

function readSmtpEnvOverrides(): Partial<DbSmtpConfig> & { hasAnyEnv: boolean } {
  const host = cleanEnvVal(process.env.SMTP_HOST);
  const portRaw = cleanEnvVal(process.env.SMTP_PORT);
  const user = cleanEnvVal(process.env.SMTP_USER || process.env.SMTP_LOGIN);
  const pass = cleanEnvVal(process.env.SMTP_PASS || process.env.SMTP_PASSWORD);
  const fromRaw = cleanEnvVal(process.env.SMTP_FROM);
  const secureRaw = cleanEnvVal(process.env.SMTP_SECURE).toLowerCase();

  const portNum = portRaw ? parseInt(portRaw, 10) : NaN;
  const hasValidPort = Number.isFinite(portNum) && portNum > 0 && portNum <= 65535;
  const parsedFrom = fromRaw ? parseFromHeader(fromRaw) : null;

  const out: Partial<DbSmtpConfig> & { hasAnyEnv: boolean } = {
    hasAnyEnv: Boolean(host || portRaw || user || pass || fromRaw || secureRaw)
  };
  if (host) out.host = host;
  if (hasValidPort) out.port = portNum;
  if (secureRaw === 'true' || secureRaw === '1') out.secure = true;
  else if (secureRaw === 'false' || secureRaw === '0') out.secure = false;
  else if (hasValidPort) out.secure = portNum === 465;
  if (user) out.user = user;
  if (pass) out.pass = pass;
  if (parsedFrom?.fromName) out.fromName = parsedFrom.fromName;
  if (parsedFrom?.fromEmail) out.fromEmail = parsedFrom.fromEmail;
  else if (user && !fromRaw) out.fromEmail = user;
  return out;
}

function buildInitialSmtpConfig(): DbSmtpConfig {
  const env = readSmtpEnvOverrides();
  const port = env.port || 465;
  return {
    host: env.host || 'mail.hosting.reg.ru',
    port,
    secure: env.secure !== undefined ? env.secure : port === 465,
    user: env.user || 'info@arenda-ropa.com',
    pass: env.pass || '',
    fromName: env.fromName || 'ИИSMM',
    fromEmail: env.fromEmail || env.user || 'info@arenda-ropa.com',
    defaultTelegramBatchSize: 5,
    defaultTelegramDelayMs: 1000,
    defaultEmailBatchSize: 3,
    defaultEmailDelayMs: 2000,
    updatedAt: new Date().toISOString()
  };
}

function normalizeSmtpHost(rawHost: unknown): string {
  return String(rawHost || '')
    .trim()
    .replace(/^(https?|smtps?):\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
}

export function sanitizeSmtpConfig(raw: Partial<DbSmtpConfig>, existingPass = ''): DbSmtpConfig {
  const port = Math.min(65535, Math.max(1, Number(raw.port) || 465));
  const rawPass = typeof raw.pass === 'string' ? raw.pass : '';
  const keepExistingPass = rawPass === '' || rawPass === '••••••••' || /^\*+$/.test(rawPass);
  return {
    host: normalizeSmtpHost(raw.host),
    port,
    secure: raw.secure !== undefined ? Boolean(raw.secure) : port === 465,
    user: String(raw.user || '').trim(),
    pass: keepExistingPass ? existingPass : rawPass,
    fromName: String(raw.fromName || 'ИИSMM').trim() || 'ИИSMM',
    fromEmail: String(raw.fromEmail || raw.user || '').trim(),
    defaultTelegramBatchSize: Math.min(100, Math.max(1, Number(raw.defaultTelegramBatchSize) || 5)),
    defaultTelegramDelayMs: Math.min(90000, Math.max(100, Number(raw.defaultTelegramDelayMs) || 1000)),
    defaultEmailBatchSize: Math.min(100, Math.max(1, Number(raw.defaultEmailBatchSize) || 3)),
    defaultEmailDelayMs: Math.min(90000, Math.max(200, Number(raw.defaultEmailDelayMs) || 2000)),
    updatedAt: new Date().toISOString()
  };
}

export function toSafeSmtpConfigView(cfg: DbSmtpConfig): SafeSmtpConfigView {
  const { pass, ...rest } = cfg;
  const hasPassword = Boolean(pass && pass.trim().length > 0);
  const passwordHint = hasPassword
    ? `Сохранён в БД (${pass.length} симв.)`
    : 'Пароль не задан в БД';
  return {
    ...rest,
    hasPassword,
    passwordHint
  };
}

async function persistSmtpConfigRecord(cfg: DbSmtpConfig): Promise<void> {
  const nowIso = cfg.updatedAt || new Date().toISOString();
  const jsonVal = JSON.stringify(cfg);

  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
    [SMTP_SETTING_KEY, jsonVal, nowIso],
    { safeMode: false, retries: 2 }
  );

  const db = await getPgDB();
  db.run(
    `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)`,
    [SMTP_SETTING_KEY, jsonVal, nowIso]
  );
  await refreshTableCacheFromCloud('app_settings').catch(() => null);
  savePgDB();
}

export async function syncSmtpEnvSecretsToDb(forceOverwrite = false): Promise<DbSmtpConfig> {
  const current = await getSmtpConfigFromDbInternal(false);
  const env = readSmtpEnvOverrides();

  if (!env.hasAnyEnv) {
    return current;
  }

  const needsPasswordHydration = !current.pass && Boolean(env.pass);
  const needsHostOrUser = (!current.host && Boolean(env.host)) || (!current.user && Boolean(env.user));

  if (forceOverwrite || needsPasswordHydration || needsHostOrUser) {
    const merged = sanitizeSmtpConfig(
      {
        ...current,
        ...(env.host ? { host: env.host } : {}),
        ...(env.port ? { port: env.port } : {}),
        ...(env.secure !== undefined ? { secure: env.secure } : {}),
        ...(env.user ? { user: env.user } : {}),
        ...(env.pass ? { pass: env.pass } : {}),
        ...(env.fromName ? { fromName: env.fromName } : {}),
        ...(env.fromEmail ? { fromEmail: env.fromEmail } : {})
      },
      current.pass
    );
    await persistSmtpConfigRecord(merged);
    console.log('[SMTP DB] Синхронизированы секреты SMTP из переменных окружения в PostgreSQL app_settings.');
    return merged;
  }

  return current;
}

async function getSmtpConfigFromDbInternal(allowEnvHydration: boolean): Promise<DbSmtpConfig> {
  let foundCfg: DbSmtpConfig | null = null;
  let needsNormalizationSave = false;

  // 1) Read from Cloud PG first so server updates never revert to hardcoded defaults
  try {
    const cloudRes = await pgQuery<{ setting_value?: string; updated_at?: string }>(
      `SELECT setting_value, updated_at FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [SMTP_SETTING_KEY],
      { safeMode: true, retries: 1 }
    );
    const row = cloudRes.rows?.[0];
    if (row?.setting_value) {
      const parsed = JSON.parse(String(row.setting_value));
      foundCfg = sanitizeSmtpConfig(parsed, String(parsed.pass || ''));
      if (String(parsed.host || '').trim() !== foundCfg.host) {
        needsNormalizationSave = true;
      }
    }
  } catch {}

  // 2) Fallback to hydrated pg-mem
  if (!foundCfg) {
    try {
      const db = getSyncPgDB() || (await getPgDB());
      const res = db.exec(
        `SELECT setting_value FROM app_settings WHERE setting_key = ? LIMIT 1`,
        [SMTP_SETTING_KEY]
      );
      const rawVal = res?.[0]?.values?.[0]?.[0];
      if (rawVal) {
        const parsed = JSON.parse(String(rawVal));
        foundCfg = sanitizeSmtpConfig(parsed, String(parsed.pass || ''));
        if (String(parsed.host || '').trim() !== foundCfg.host) {
          needsNormalizationSave = true;
        }
      }
    } catch {}
  }

  if (foundCfg) {
    if (allowEnvHydration && !foundCfg.pass) {
      const env = readSmtpEnvOverrides();
      if (env.pass) {
        const hydrated = sanitizeSmtpConfig(
          {
            ...foundCfg,
            ...(env.host ? { host: env.host } : {}),
            ...(env.port ? { port: env.port } : {}),
            ...(env.secure !== undefined ? { secure: env.secure } : {}),
            ...(env.user ? { user: env.user } : {}),
            pass: env.pass,
            ...(env.fromName ? { fromName: env.fromName } : {}),
            ...(env.fromEmail ? { fromEmail: env.fromEmail } : {})
          },
          foundCfg.pass
        );
        await persistSmtpConfigRecord(hydrated).catch(() => null);
        return hydrated;
      }
    }
    if (needsNormalizationSave) {
      await persistSmtpConfigRecord(foundCfg).catch(() => null);
    }
    return foundCfg;
  }

  // 3) First-time bootstrap into PostgreSQL app_settings (ON CONFLICT DO NOTHING)
  const initial = buildInitialSmtpConfig();
  const nowIso = initial.updatedAt || new Date().toISOString();
  const jsonVal = JSON.stringify(initial);
  try {
    await pgQuery(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (setting_key) DO NOTHING`,
      [SMTP_SETTING_KEY, jsonVal, nowIso],
      { safeMode: false, retries: 1 }
    );
    const db = await getPgDB().catch(() => getSyncPgDB());
    if (db) {
      db.run(
        `INSERT OR IGNORE INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)`,
        [SMTP_SETTING_KEY, jsonVal, nowIso]
      );
      savePgDB();
    }
  } catch {}

  return initial;
}

export async function getSmtpConfigFromDb(): Promise<DbSmtpConfig> {
  return getSmtpConfigFromDbInternal(true);
}

export async function saveSmtpConfigToDb(partial: Partial<DbSmtpConfig>): Promise<DbSmtpConfig> {
  const current = await getSmtpConfigFromDbInternal(false);
  const next = sanitizeSmtpConfig({ ...current, ...partial }, current.pass);
  await persistSmtpConfigRecord(next);
  return next;
}

export interface ColdSmtpConfig extends DbSmtpConfig {
  useSeparateColdSmtp: boolean;
  maxPerHour: number;
  jitterMaxMs: number;
}

export async function getColdSmtpConfigFromDb(): Promise<ColdSmtpConfig> {
  const base = await getSmtpConfigFromDb();
  let parsed: any = null;
  try {
    const cloudRes = await pgQuery<{ setting_value?: string }>(
      `SELECT setting_value FROM app_settings WHERE setting_key = $1 LIMIT 1`,
      [COLD_SMTP_SETTING_KEY],
      { safeMode: true, retries: 1 }
    );
    if (cloudRes.rows?.[0]?.setting_value) {
      parsed = JSON.parse(String(cloudRes.rows[0].setting_value));
    }
  } catch {}

  if (!parsed) {
    try {
      const db = getSyncPgDB() || (await getPgDB());
      const res = db.exec(`SELECT setting_value FROM app_settings WHERE setting_key = ? LIMIT 1`, [COLD_SMTP_SETTING_KEY]);
      if (res?.[0]?.values?.[0]?.[0]) {
        parsed = JSON.parse(String(res[0].values[0][0]));
      }
    } catch {}
  }

  const sanitized = sanitizeSmtpConfig(
    {
      ...base,
      defaultEmailBatchSize: 2,
      defaultEmailDelayMs: 3000,
      ...(parsed || {})
    },
    String(parsed?.pass || '')
  );

  return {
    ...sanitized,
    useSeparateColdSmtp: Boolean(parsed?.useSeparateColdSmtp),
    maxPerHour: Math.min(500, Math.max(5, Number(parsed?.maxPerHour) || 60)),
    jitterMaxMs: Math.min(5000, Math.max(0, Number(parsed?.jitterMaxMs ?? 1200)))
  };
}

export async function saveColdSmtpConfigToDb(partial: Partial<ColdSmtpConfig>): Promise<ColdSmtpConfig> {
  const current = await getColdSmtpConfigFromDb();
  const baseMerged = sanitizeSmtpConfig({ ...current, ...partial }, current.pass);
  const next: ColdSmtpConfig = {
    ...baseMerged,
    useSeparateColdSmtp:
      partial.useSeparateColdSmtp !== undefined
        ? Boolean(partial.useSeparateColdSmtp)
        : current.useSeparateColdSmtp,
    maxPerHour: Math.min(500, Math.max(5, Number(partial.maxPerHour ?? current.maxPerHour) || 60)),
    jitterMaxMs: Math.min(5000, Math.max(0, Number(partial.jitterMaxMs ?? current.jitterMaxMs) ?? 1200))
  };

  const nowIso = next.updatedAt || new Date().toISOString();
  const jsonVal = JSON.stringify(next);
  await pgQuery(
    `INSERT INTO app_settings (setting_key, setting_value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = EXCLUDED.updated_at`,
    [COLD_SMTP_SETTING_KEY, jsonVal, nowIso],
    { safeMode: false, retries: 2 }
  );
  const db = await getPgDB();
  db.run(
    `INSERT OR REPLACE INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)`,
    [COLD_SMTP_SETTING_KEY, jsonVal, nowIso]
  );
  await refreshTableCacheFromCloud('app_settings').catch(() => null);
  savePgDB();
  return next;
}

export function htmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function createReusableSmtpTransporter(cfg: DbSmtpConfig): Transporter {
  if (!cfg.host || !cfg.user) {
    throw new Error('SMTP хост и логин не заполнены в настройках базы данных');
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    connectionTimeout: 15000,
    greetingTimeout: 12000,
    socketTimeout: 20000,
    auth: cfg.pass
      ? { user: cfg.user, pass: cfg.pass }
      : { user: cfg.user, pass: '' },
    tls: { rejectUnauthorized: false }
  });
}

export function formatSmtpFromHeader(cfg: DbSmtpConfig): string {
  const email = (cfg.fromEmail || cfg.user || 'noreply@localhost').trim();
  const safeName = (cfg.fromName || 'ИИSMM').replace(/"/g, '').trim();
  return `"${safeName}" <${email}>`;
}

export async function sendEmailWithDbSmtp(params: {
  to: string;
  subject: string;
  html: string;
  text?: string;
  headers?: Record<string, string>;
  transporter?: Transporter;
  cfgOverride?: DbSmtpConfig;
}): Promise<{ ok: boolean; messageId?: string; simulated?: boolean; error?: string }> {
  const cfg = params.cfgOverride || (await getSmtpConfigFromDb());
  const plainText = (params.text || '').trim() || htmlToPlainText(params.html) || params.subject;
  const from = formatSmtpFromHeader(cfg);

  if (!cfg.host || !cfg.user || !cfg.pass) {
    console.warn(`[SMTP DB] Пропущена реальная отправка на ${params.to}: не задан пароль или хост SMTP в app_settings.`);
    return {
      ok: false,
      simulated: true,
      error: 'SMTP пароль или сервер не настроены в базе данных (раздел «Рассылка» → «Настройки SMTP»).'
    };
  }

  const transporter = params.transporter || createReusableSmtpTransporter(cfg);
  try {
    const info = await transporter.sendMail({
      from,
      to: params.to,
      subject: params.subject,
      text: plainText,
      html: params.html,
      ...(params.headers ? { headers: params.headers } : {})
    });
    return {
      ok: true,
      messageId: String(info?.messageId || `smtp_${Date.now()}`)
    };
  } catch (err: any) {
    const msg = String(err?.message || err || 'Ошибка SMTP');
    return {
      ok: false,
      error: msg
    };
  }
}
