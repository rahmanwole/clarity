import crypto from 'crypto';
import { next } from '@vercel/functions';

const COOKIE_NAME = 'clarity_session';
const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

const NOINDEX_HEADERS: Record<string, string> = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
  'Cache-Control': 'private, no-store, max-age=0',
};

function getSecret(): string {
  return process.env.CLARITY_AUTH_SECRET || process.env.CLARITY_PASSCODE || '';
}

function getExpectedPasscode(): string {
  return (process.env.CLARITY_PASSCODE || '').trim();
}

function signToken(issuedAt: string): string {
  const sig = crypto
    .createHmac('sha256', getSecret())
    .update(issuedAt)
    .digest('base64url');
  return `${issuedAt}.${sig}`;
}

function verifyToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [issuedAt, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getSecret())
    .update(issuedAt)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  if (!crypto.timingSafeEqual(a, b)) return false;

  const ageSec = (Date.now() - Number(issuedAt)) / 1000;
  return !isNaN(ageSec) && ageSec >= 0 && ageSec <= SESSION_MAX_AGE;
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return out;
}

function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function renderLockScreen(errorMsg = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />
  <meta name="robots" content="noindex, nofollow, noarchive, nosnippet, noimageindex" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="Clarity" />
  <link rel="manifest" href="/manifest.json" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <title>Clarity</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif;
      background: #ffffff; color: #101010;
    }
    @media (prefers-color-scheme: dark) {
      html, body { background: #101010; color: #f5f5f5; }
      input { background: #1c1c1c !important; border-color: #2e2e2e !important; color: #f5f5f5 !important; }
      button { background: #f5f5f5 !important; color: #101010 !important; }
    }
    body {
      display: flex; align-items: center; justify-content: center;
      padding: env(safe-area-inset-top) 28px env(safe-area-inset-bottom);
    }
    .box { width: 100%; max-width: 310px; text-align: center; }
    h1 { font-size: 28px; font-weight: 700; letter-spacing: -0.7px; margin: 0 0 8px; }
    p { font-size: 14px; color: #8e8e93; margin: 0 0 26px; }
    input {
      width: 100%; padding: 15px 16px; border-radius: 14px;
      border: 1px solid #e2e2e2; background: #f7f7f7;
      font-size: 18px; text-align: center; letter-spacing: 3px;
      outline: none; margin-bottom: 12px;
    }
    button {
      width: 100%; padding: 15px; border-radius: 14px; border: none;
      background: #101010; color: #ffffff; font-size: 15px; font-weight: 600;
      cursor: pointer;
    }
    .err { color: #d93838; font-size: 13px; margin-top: 12px; }
  </style>
</head>
<body>
  <form class="box" method="POST" action="/__unlock">
    <h1>Clarity</h1>
    <p>Private personal space</p>
    <input type="password" name="passcode" inputmode="numeric" autocomplete="current-password" placeholder="Passcode" required autofocus />
    <button type="submit">Unlock</button>
    ${errorMsg ? `<div class="err">${errorMsg}</div>` : ''}
  </form>
</body>
</html>`;
}

export default async function proxy(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;

  // Always serve robots.txt cleanly so crawlers immediately back off
  if (path === '/robots.txt') {
    return new Response('User-agent: *\nDisallow: /\n', {
      status: 200,
      headers: { 'Content-Type': 'text/plain', ...NOINDEX_HEADERS },
    });
  }

  // Allow PWA manifest & icon so iOS "Add to Home Screen" works cleanly
  if (path === '/manifest.json' || path === '/apple-touch-icon.png' || path === '/favicon.ico') {
    return next({ headers: NOINDEX_HEADERS });
  }

  // If no CLARITY_PASSCODE is configured, allow open access (passcode lock is opt-in)
  const expectedPasscode = getExpectedPasscode();
  if (!expectedPasscode) {
    return next({ headers: NOINDEX_HEADERS });
  }

  // Handle unlock POST
  if (path === '/__unlock' && request.method === 'POST') {
    const form = (await request.formData()) as any;
    const submitted = String(form.get('passcode') || '').trim();
    if (constantTimeEquals(submitted, expectedPasscode)) {
      const token = signToken(String(Date.now()));
      return new Response(null, {
        status: 303,
        headers: {
          Location: '/',
          'Set-Cookie': `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}`,
          ...NOINDEX_HEADERS,
        },
      });
    }
    return new Response(renderLockScreen('Incorrect passcode'), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...NOINDEX_HEADERS },
    });
  }

  // Handle logout
  if (path === '/__lock') {
    return new Response(null, {
      status: 303,
      headers: {
        Location: '/',
        'Set-Cookie': `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`,
        ...NOINDEX_HEADERS,
      },
    });
  }

  // Verify signed session cookie before serving ANY app HTML, JS bundle, or data
  const cookies = parseCookies(request.headers.get('cookie'));
  if (verifyToken(cookies[COOKIE_NAME])) {
    return next({ headers: NOINDEX_HEADERS });
  }

  // Unauthenticated: show lock screen on root/navigation, 401 on raw JS/asset fetches
  const accept = request.headers.get('accept') || '';
  if (path === '/' || accept.includes('text/html')) {
    return new Response(renderLockScreen(), {
      status: 401,
      headers: { 'Content-Type': 'text/html; charset=utf-8', ...NOINDEX_HEADERS },
    });
  }

  return new Response('Unauthorized', {
    status: 401,
    headers: { 'Content-Type': 'text/plain', ...NOINDEX_HEADERS },
  });
}
