import express, { type Request, type Response } from 'express';
import dns from 'dns/promises';
import net from 'net';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80') || normalized.startsWith('ff')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIp(normalized.slice(7));
    }
    return false;
  }
  return true;
}

async function validateTargetUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; error: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, error: 'Некорректный URL назначения.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Разрешены только протоколы HTTP и HTTPS.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname === 'metadata.google.internal'
  ) {
    return { ok: false, error: 'Доступ к локальным и служебным адресам заблокирован.' };
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      return { ok: false, error: 'Доступ к приватным IP-адресам заблокирован.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const resolved = await dns.lookup(hostname, { all: true });
    if (resolved.length === 0) {
      return { ok: false, error: 'Не удалось разрешить доменное имя.' };
    }
    for (const record of resolved) {
      if (isPrivateIp(record.address)) {
        return { ok: false, error: 'Адрес указывает на внутреннюю сеть и заблокирован.' };
      }
    }
  } catch {
    return { ok: false, error: 'Ошибка DNS при проверке целевого сервера.' };
  }

  return { ok: true, url: parsed };
}

interface ProxyRequestBody {
  url?: unknown;
  method?: unknown;
  headers?: unknown;
  body?: unknown;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Optional BYOK CORS proxy: validates destination strictly and never stores or logs keys.
  app.all('/api/llm-proxy', async (req: Request, res: Response) => {
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }

    const headerTarget =
      typeof req.headers['x-target-url'] === 'string' ? req.headers['x-target-url'].trim() : '';
    const queryTarget =
      typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const directTargetUrl = headerTarget || queryTarget;

    const allowedHeaderNames = new Set([
      'content-type',
      'authorization',
      'x-api-key',
      'x-goog-api-key',
      'http-referer',
      'x-title',
      'accept',
    ]);

    let rawUrl = '';
    let method: 'GET' | 'POST' = req.method === 'GET' ? 'GET' : 'POST';
    const outgoingHeaders: Record<string, string> = {};
    let outgoingBody: string | undefined;

    if (directTargetUrl) {
      rawUrl = directTargetUrl;
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.status(405).json({ error: 'Метод не поддерживается прокси.' });
        return;
      }
      for (const [k, v] of Object.entries(req.headers)) {
        if (allowedHeaderNames.has(k.toLowerCase()) && typeof v === 'string' && v.length > 0) {
          outgoingHeaders[k] = v;
        }
      }
      if (method === 'POST' && req.body !== undefined) {
        outgoingBody = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
        if (!outgoingHeaders['Content-Type'] && !outgoingHeaders['content-type']) {
          outgoingHeaders['Content-Type'] = 'application/json';
        }
      }
    } else if (req.method === 'POST') {
      const payload = (req.body ?? {}) as ProxyRequestBody;
      rawUrl = typeof payload.url === 'string' ? payload.url.trim() : '';
      method = payload.method === 'GET' ? 'GET' : 'POST';
      if (payload.headers && typeof payload.headers === 'object' && !Array.isArray(payload.headers)) {
        for (const [k, v] of Object.entries(payload.headers as Record<string, unknown>)) {
          if (allowedHeaderNames.has(k.toLowerCase()) && typeof v === 'string') {
            outgoingHeaders[k] = v;
          }
        }
      }
      if (method === 'POST' && payload.body !== undefined) {
        outgoingBody = typeof payload.body === 'string' ? payload.body : JSON.stringify(payload.body);
        if (!outgoingHeaders['Content-Type'] && !outgoingHeaders['content-type']) {
          outgoingHeaders['Content-Type'] = 'application/json';
        }
      }
    }

    if (!rawUrl) {
      res.status(400).json({ error: 'Не указан URL запроса (передайте x-target-url или ?url=).' });
      return;
    }

    const check = await validateTargetUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);

    try {
      const fetchInit: RequestInit = {
        method,
        headers: outgoingHeaders,
        redirect: 'error',
        signal: controller.signal,
      };
      if (method === 'POST' && outgoingBody !== undefined) {
        fetchInit.body = outgoingBody;
      }

      const upstream = await fetch(check.url.toString(), fetchInit);
      const rawText = await upstream.text();
      const contentType = upstream.headers.get('content-type') ?? 'application/json; charset=utf-8';
      res.status(upstream.status).setHeader('Content-Type', contentType).send(rawText);
    } catch (err) {
      const message = err instanceof Error && err.name === 'AbortError'
        ? 'Таймаут ожидания ответа от LLM-сервера (60 сек).'
        : 'Не удалось выполнить запрос через серверный прокси.';
      res.status(502).json({ error: message });
    } finally {
      clearTimeout(timeout);
    }
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Баньши server listening on http://localhost:${PORT}`);
  });
}

void startServer();
