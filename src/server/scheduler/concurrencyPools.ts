import { isScenarioAbortedError, sleepWithSignal, throwIfAborted } from '../protalk/protalkBotTransport';

export class AsyncSemaphore {
  private readonly maxConcurrency: number;
  private activeCount = 0;
  private readonly waitQueue: Array<{
    resolve: () => void;
    reject: (err: unknown) => void;
  }> = [];

  constructor(maxConcurrency: number) {
    this.maxConcurrency = Math.max(1, Math.floor(maxConcurrency));
  }

  public getStats(): { active: number; queued: number; max: number } {
    return {
      active: this.activeCount,
      queued: this.waitQueue.length,
      max: this.maxConcurrency
    };
  }

  public async acquire(signal?: AbortSignal): Promise<() => void> {
    throwIfAborted(signal);

    if (this.activeCount < this.maxConcurrency) {
      this.activeCount += 1;
      return this.createRelease();
    }

    return new Promise<() => void>((resolve, reject) => {
      let settled = false;
      const entry = {
        resolve: () => {
          if (settled) return;
          settled = true;
          cleanupSignal();
          this.activeCount += 1;
          resolve(this.createRelease());
        },
        reject: (err: unknown) => {
          if (settled) return;
          settled = true;
          cleanupSignal();
          reject(err);
        }
      };

      const onAbort = () => {
        const idx = this.waitQueue.indexOf(entry);
        if (idx >= 0) {
          this.waitQueue.splice(idx, 1);
        }
        entry.reject(
          isScenarioAbortedError((signal as any)?.reason)
            ? (signal as any).reason
            : new Error('Операция отменена пользователем')
        );
      };

      const cleanupSignal = () => {
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
      };

      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }

      this.waitQueue.push(entry);
    });
  }

  public async run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    const release = await this.acquire(signal);
    try {
      return await fn();
    } finally {
      release();
    }
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeCount = Math.max(0, this.activeCount - 1);
      const next = this.waitQueue.shift();
      if (next) {
        next.resolve();
      }
    };
  }
}

/**
 * Bounded concurrency pools for a single backend server serving hundreds of accounts.
 * Most wall-clock time in AI scenarios is waiting on external ProTalk/image HTTP responses,
 * so bounded async pools maximize throughput while protecting upstream APIs & memory.
 */
export const llmTextSemaphore = new AsyncSemaphore(
  Math.max(2, Number(process.env.LLM_MAX_CONCURRENCY || 8))
);

export const imageGenSemaphore = new AsyncSemaphore(
  Math.max(2, Number(process.env.IMAGE_GEN_MAX_CONCURRENCY || 6))
);

export const telegramSendSemaphore = new AsyncSemaphore(
  Math.max(3, Number(process.env.TELEGRAM_SEND_MAX_CONCURRENCY || 12))
);

class TelegramRateGuard {
  private globalNextAllowedMs = 0;
  private readonly perTargetNextMs = new Map<string, number>();

  public async waitTurn(targetKey: string, signal?: AbortSignal): Promise<void> {
    const cleanKey = String(targetKey || 'default').toLowerCase().trim() || 'default';
    const now = Date.now();
    const targetNext = this.perTargetNextMs.get(cleanKey) || 0;
    const waitUntil = Math.max(now, this.globalNextAllowedMs, targetNext);

    // Reserve next slot smoothly (global 45ms spacing ~22 req/s, per-channel 900ms spacing)
    this.globalNextAllowedMs = Math.max(waitUntil, now) + 45;
    this.perTargetNextMs.set(cleanKey, Math.max(waitUntil, now) + 900);

    const delayMs = waitUntil - now;
    if (delayMs > 0) {
      await sleepWithSignal(delayMs, signal);
    }

    if (this.perTargetNextMs.size > 1500) {
      const threshold = Date.now() - 120_000;
      for (const [k, ts] of this.perTargetNextMs.entries()) {
        if (ts < threshold) this.perTargetNextMs.delete(k);
      }
    }
  }

  public recordRetryAfter(targetKey: string, retryAfterSec: number): void {
    const cleanKey = String(targetKey || 'default').toLowerCase().trim() || 'default';
    const waitMs = Math.min(120_000, Math.max(1000, Math.ceil(retryAfterSec * 1000) + 250));
    const until = Date.now() + waitMs;
    const prev = this.perTargetNextMs.get(cleanKey) || 0;
    this.perTargetNextMs.set(cleanKey, Math.max(prev, until));
  }
}

export const telegramRateGuard = new TelegramRateGuard();

export function extractTelegramRetryAfterSec(errorTextOrObj: unknown): number | null {
  if (!errorTextOrObj) return null;
  if (typeof errorTextOrObj === 'object') {
    const anyObj = errorTextOrObj as any;
    const paramRetry = Number(anyObj?.parameters?.retry_after || 0);
    if (paramRetry > 0) return paramRetry;
  }
  const str = typeof errorTextOrObj === 'string' ? errorTextOrObj : JSON.stringify(errorTextOrObj);
  const m = str.match(/retry[_\s]?after\s*[:=]?\s*(\d+)/i);
  if (m && m[1]) {
    const sec = Number(m[1]);
    return Number.isFinite(sec) && sec > 0 ? sec : null;
  }
  return null;
}
