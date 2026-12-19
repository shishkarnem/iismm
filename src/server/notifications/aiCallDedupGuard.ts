import {
  buildActionDedupHash,
  claimHourlyActionSlot,
  DEFAULT_HOURLY_DEDUP_MS,
  finalizeHourlyActionSlot
} from './hourlyDedupGuard';
import { isScenarioAbortedError, throwIfAborted } from '../protalk/protalkBotTransport';

interface CachedAiValue<T> {
  value: T;
  expiresAtMs: number;
}

const completedAiCache = new Map<string, CachedAiValue<any>>();
const inFlightAiPromises = new Map<string, Promise<any>>();

export function buildAiDedupSignature(params: {
  fn: string;
  userId?: string | number;
  prompt: string;
  extra?: Record<string, any>;
}): string {
  const cleanFn = String(params.fn || 'ai').trim();
  const cleanUid = String(params.userId || 'anon').trim();
  const normPrompt = String(params.prompt || '').replace(/\s+/g, ' ').trim();
  const extraStr = params.extra ? JSON.stringify(params.extra) : '';
  return `ai_call:${cleanFn}:${buildActionDedupHash([cleanUid, normPrompt, extraStr])}`;
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    throwIfAborted(signal);
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      try {
        throwIfAborted(signal);
      } catch (e) {
        reject(e);
      }
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort);
        resolve(val);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

/**
 * Prevents duplicate AI requests within 1 hour for the same user + prompt + parameters
 * and coalesces simultaneous in-flight identical requests.
 *
 * Exception: whenever an execution fails (error / timeout / 5xx), the dedup slot is
 * immediately released as 'failed' so error recovery & restarts proceed without delay.
 */
export async function runWithAiHourlyDedup<T>(params: {
  dedupKey: string;
  inFlightOnly?: boolean;
  windowMs?: number;
  signal?: AbortSignal;
  executor: () => Promise<T>;
}): Promise<{ value: T; fromDedupCache: boolean }> {
  throwIfAborted(params.signal);

  const key = String(params.dedupKey || '').trim();
  if (!key) {
    const value = await params.executor();
    return { value, fromDedupCache: false };
  }

  const nowMs = Date.now();
  const windowMs = Math.max(1000, Number(params.windowMs ?? DEFAULT_HOURLY_DEDUP_MS));

  // 1. Check in-memory 1-hour completed cache (unless interactive chat mode `inFlightOnly`)
  if (!params.inFlightOnly) {
    const cached = completedAiCache.get(key);
    if (cached) {
      if (cached.expiresAtMs > nowMs) {
        return { value: cached.value as T, fromDedupCache: true };
      }
      completedAiCache.delete(key);
    }
  }

  // 2. Coalesce concurrent identical in-flight call
  const existingFlight = inFlightAiPromises.get(key);
  if (existingFlight) {
    const sharedValue = await raceWithAbort(existingFlight, params.signal);
    return { value: sharedValue as T, fromDedupCache: true };
  }

  // 3. Check persistent DB cache (cross-restart / cross-worker protection for stateless calls)
  let slotClaimed = false;
  if (!params.inFlightOnly) {
    const slot = await claimHourlyActionSlot({
      dedupKey: key,
      category: 'ai_request',
      windowMs,
      inProgressTtlMs: 3 * 60 * 1000
    });

    if (!slot.claimed && slot.cachedPayloadJson) {
      try {
        const parsed = JSON.parse(slot.cachedPayloadJson) as T;
        completedAiCache.set(key, { value: parsed, expiresAtMs: nowMs + windowMs });
        return { value: parsed, fromDedupCache: true };
      } catch {
        // Invalid/missing persisted payload: allow fresh execution rather than crashing
      }
    }
    slotClaimed = slot.claimed;
  }

  const flightPromise = (async () => {
    try {
      const result = await params.executor();
      if (!params.inFlightOnly) {
        completedAiCache.set(key, { value: result, expiresAtMs: Date.now() + windowMs });
        let serialized: string | null = null;
        try {
          const candidate = JSON.stringify(result);
          if (candidate && candidate.length <= 65000) {
            serialized = candidate;
          }
        } catch {}
        if (slotClaimed || serialized) {
          await finalizeHourlyActionSlot({
            dedupKey: key,
            category: 'ai_request',
            status: 'completed',
            windowMs,
            payloadJson: serialized
          }).catch(() => null);
        }
      }
      return result;
    } catch (err: any) {
      // Mandatory exception: on error or abort, release immediately so error restart works right away
      completedAiCache.delete(key);
      if (!params.inFlightOnly) {
        const errMsg = isScenarioAbortedError(err) ? 'aborted' : String(err?.message || err || 'failed');
        await finalizeHourlyActionSlot({
          dedupKey: key,
          category: 'ai_request',
          status: 'failed',
          errorMsg: errMsg
        }).catch(() => null);
      }
      throw err;
    } finally {
      inFlightAiPromises.delete(key);
    }
  })();

  inFlightAiPromises.set(key, flightPromise);
  const value = await raceWithAbort(flightPromise, params.signal);
  return { value, fromDedupCache: false };
}
