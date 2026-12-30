import type { Request, Response } from 'express';
import { Readable } from 'stream';
import { normalizeProTalkMediaUrl } from '../../constants/proTalkStorage';

const BLOCKED_HOSTNAME_EXACT = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata'
]);

export function isDisallowedProxyHost(rawHostname: string): boolean {
  const host = String(rawHostname || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (BLOCKED_HOSTNAME_EXACT.has(host)) return true;
  if (host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.localhost')) {
    return true;
  }

  // IPv6 loopback / unique local / link-local
  if (host === '::' || host === '::1' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }

  // IPv4 checks
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function buildMediaProxyCandidates(rawUrl: string): string[] {
  const normalized = normalizeProTalkMediaUrl(rawUrl) || rawUrl;
  const seen = new Set<string>();
  const candidates: string[] = [];

  const pushUnique = (u: string) => {
    const clean = String(u || '').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    candidates.push(clean);
  };

  pushUnique(normalized);
  if (normalized !== rawUrl) {
    pushUnique(rawUrl);
  }
  if (/^https?:\/\/file\.pro-talk\.ru\/tgf\//i.test(normalized)) {
    const hash = normalized.replace(/^https?:\/\/file\.pro-talk\.ru\/tgf\//i, '');
    if (hash) {
      pushUnique(`https://filestore.pro-talk.ru/${hash}`);
    }
  }
  return candidates;
}

export async function handleMediaProxyRequest(req: Request, res: Response): Promise<void> {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
      res.status(400).json({ error: 'Некорректный URL медиафайла' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Некорректный формат URL медиафайла' });
      return;
    }

    if (
      (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
      isDisallowedProxyHost(parsedUrl.hostname)
    ) {
      res.status(400).json({ error: 'Запрещённый адрес медиафайла' });
      return;
    }

    const candidates = buildMediaProxyCandidates(rawUrl);
    const incomingRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const method = req.method === 'HEAD' ? 'HEAD' : 'GET';
    const isSilent = req.query.silent === '1';

    let upstreamRes: globalThis.Response | null = null;
    for (const candidateUrl of candidates) {
      let candidateHost = '';
      try {
        const cUrl = new URL(candidateUrl);
        candidateHost = cUrl.hostname;
        if (isDisallowedProxyHost(candidateHost)) continue;
      } catch {
        continue;
      }

      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (compatible; IISMM-MediaProxy/1.0)',
        Accept: 'image/*,video/*,audio/*,*/*;q=0.8'
      };
      if (incomingRange) {
        headers.Range = incomingRange;
      }

      const timeoutMs = isSilent ? 12000 : 25000;
      try {
        let attempt = await fetch(candidateUrl, {
          method,
          headers,
          signal: AbortSignal.timeout(timeoutMs)
        });
        if (method === 'HEAD' && attempt.status === 405) {
          attempt = await fetch(candidateUrl, {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(timeoutMs)
          });
        }
        if (attempt.ok || attempt.status === 206) {
          upstreamRes = attempt;
          break;
        }
        if (!upstreamRes) {
          upstreamRes = attempt;
        }
      } catch {
        // try next candidate
      }
    }

    if (!upstreamRes || (!upstreamRes.ok && upstreamRes.status !== 206)) {
      const status = upstreamRes?.status || 502;
      if (isSilent && status >= 400) {
        const isPermanent = status === 404 || status === 410;
        res.setHeader('X-Media-Gone', isPermanent ? '1' : '0');
        res.setHeader('Cache-Control', isPermanent ? 'public, max-age=3600' : 'no-store');
        res.status(204).end();
        return;
      }
      res.status(status).send('Ошибка загрузки медиафайла с удалённого сервера');
      return;
    }

    const responseStatus = upstreamRes.status === 206 ? 206 : 200;
    const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
    const contentLength = upstreamRes.headers.get('content-length');
    const contentRange = upstreamRes.headers.get('content-range');
    const acceptRanges = upstreamRes.headers.get('accept-ranges') || 'bytes';
    const etag = upstreamRes.headers.get('etag');
    const lastModified = upstreamRes.headers.get('last-modified');

    res.status(responseStatus);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', acceptRanges);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);
    if (etag) res.setHeader('ETag', etag);
    if (lastModified) res.setHeader('Last-Modified', lastModified);

    if (method === 'HEAD' || !upstreamRes.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstreamRes.body as any);
    const cleanup = () => {
      try {
        nodeStream.destroy();
      } catch {}
    };
    req.on('close', cleanup);
    nodeStream.on('error', () => {
      if (!res.headersSent) {
        if (isSilent) {
          res.status(204).end();
        } else {
          res.status(502).end();
        }
      } else {
        res.end();
      }
    });
    nodeStream.pipe(res);
  } catch (err: any) {
    if (!res.headersSent) {
      if (req.query.silent === '1') {
        res.setHeader('X-Media-Gone', '0');
        res.setHeader('Cache-Control', 'no-store');
        res.status(204).end();
      } else {
        res.status(500).json({ error: 'Ошибка медиа-прокси: ' + (err?.message || String(err)) });
      }
    } else {
      res.end();
    }
  }
}
