const MSK_OFFSET_MS = 3 * 3600 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface ScenarioPauseStatus {
  isPaused: boolean;
  isTimedPause: boolean;
  isDueForAutoResume: boolean;
  resumeAtIso: string | null;
  resumeAtLabelMsk: string;
  remainingText: string;
  reason: string;
}

export function formatMskDateTimeLabel(isoOrMs?: string | number | null): string {
  if (!isoOrMs) return '';
  const dt = new Date(isoOrMs);
  if (Number.isNaN(dt.getTime())) return '';
  const shifted = new Date(dt.getTime() + MSK_OFFSET_MS);
  const dd = pad2(shifted.getUTCDate());
  const mm = pad2(shifted.getUTCMonth() + 1);
  const yyyy = shifted.getUTCFullYear();
  const hh = pad2(shifted.getUTCHours());
  const min = pad2(shifted.getUTCMinutes());
  return `${dd}.${mm}.${yyyy} в ${hh}:${min} МСК`;
}

export function formatMskShortLabel(isoOrMs?: string | number | null): string {
  if (!isoOrMs) return '';
  const dt = new Date(isoOrMs);
  if (Number.isNaN(dt.getTime())) return '';
  const shifted = new Date(dt.getTime() + MSK_OFFSET_MS);
  const dd = pad2(shifted.getUTCDate());
  const mm = pad2(shifted.getUTCMonth() + 1);
  const hh = pad2(shifted.getUTCHours());
  const min = pad2(shifted.getUTCMinutes());
  return `${dd}.${mm} ${hh}:${min} МСК`;
}

export function formatRemainingDurationRu(diffMs: number): string {
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'меньше минуты';
  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const mins = totalMinutes % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} дн.`);
  if (hours > 0) parts.push(`${hours} ч.`);
  if (days === 0 && mins > 0) parts.push(`${mins} мин.`);
  return parts.join(' ') || '1 мин.';
}

export function toMskDateAndTimeInputs(isoOrMs?: string | number | null): {
  date: string;
  time: string;
} {
  const baseMs =
    isoOrMs && Number.isFinite(new Date(isoOrMs).getTime())
      ? new Date(isoOrMs).getTime()
      : Date.now() + 3 * 3600 * 1000;
  const shifted = new Date(baseMs + MSK_OFFSET_MS);
  return {
    date: `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`,
    time: `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`
  };
}

export function computePausedUntilFromMskInputs(dateStr: string, timeStr: string): string | null {
  const dMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  const tMatch = /^(\d{2}):(\d{2})$/.exec(String(timeStr || '').trim());
  if (!dMatch || !tMatch) return null;
  const year = Number(dMatch[1]);
  const month0 = Number(dMatch[2]) - 1;
  const day = Number(dMatch[3]);
  const hour = Number(tMatch[1]);
  const minute = Number(tMatch[2]);
  if (month0 < 0 || month0 > 11 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const utcMs = Date.UTC(year, month0, day, hour, minute, 0, 0) - MSK_OFFSET_MS;
  const dt = new Date(utcMs);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

export function computeTomorrowMskTimeIso(mskHour = 9, mskMinute = 0, nowMs = Date.now()): string {
  const shiftedNow = new Date(nowMs + MSK_OFFSET_MS);
  const candidate =
    Date.UTC(
      shiftedNow.getUTCFullYear(),
      shiftedNow.getUTCMonth(),
      shiftedNow.getUTCDate() + 1,
      mskHour,
      mskMinute,
      0,
      0
    ) - MSK_OFFSET_MS;
  return new Date(candidate).toISOString();
}

export function getEffectiveScenarioPauseStatus(
  scen: {
    enabled?: boolean;
    pausedUntil?: string | null;
    pauseReason?: string | null;
  } | null | undefined,
  nowMs = Date.now()
): ScenarioPauseStatus {
  if (!scen) {
    return {
      isPaused: true,
      isTimedPause: false,
      isDueForAutoResume: false,
      resumeAtIso: null,
      resumeAtLabelMsk: '',
      remainingText: '',
      reason: ''
    };
  }
  const rawUntil = String(scen.pausedUntil || '').trim();
  const parsedUntilMs = rawUntil ? Date.parse(rawUntil) : Number.NaN;
  const hasValidUntil = Boolean(rawUntil && Number.isFinite(parsedUntilMs));
  const isFutureUntil = hasValidUntil && parsedUntilMs > nowMs;
  const isDueForAutoResume = Boolean(scen.enabled === false && hasValidUntil && parsedUntilMs <= nowMs);
  const isPaused = scen.enabled === false || isFutureUntil;

  return {
    isPaused,
    isTimedPause: Boolean(isPaused && isFutureUntil),
    isDueForAutoResume,
    resumeAtIso: isFutureUntil ? new Date(parsedUntilMs).toISOString() : null,
    resumeAtLabelMsk: isFutureUntil ? formatMskDateTimeLabel(parsedUntilMs) : '',
    remainingText: isFutureUntil ? formatRemainingDurationRu(parsedUntilMs - nowMs) : '',
    reason: String(scen.pauseReason || '').trim()
  };
}

export function isScenarioPausedNow(
  scen: {
    enabled?: boolean;
    pausedUntil?: string | null;
  } | null | undefined,
  nowMs = Date.now()
): boolean {
  return getEffectiveScenarioPauseStatus(scen, nowMs).isPaused;
}
