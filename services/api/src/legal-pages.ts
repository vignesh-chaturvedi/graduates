// /privacy and /terms as plain web pages, for the dApp Store listing. The text is the same object
// the app shows, from packages/shared/src/legal.ts.

import { LEGAL_CONTACT_URL, PRIVACY, TERMS, type LegalDoc } from './shared';

const escape = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export function legalPage(doc: LegalDoc): string {
  const other = doc === PRIVACY ? { href: '/terms', label: 'Terms of Use' } : { href: '/privacy', label: 'Privacy Policy' };
  const sections = doc.sections
    .map((s) => `<h2>${escape(s.heading)}</h2>\n${s.paragraphs.map((p) => `<p>${escape(p)}</p>`).join('\n')}`)
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(doc.title)} · Graduates</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #0B0D17; color: #F7F7F2; font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width: 680px; margin: 0 auto; padding: 40px 20px 64px; }
  .brand { color: #5B78FF; letter-spacing: 0.08em; text-transform: uppercase; font-size: 13px; font-weight: 600; }
  h1 { font-family: Georgia, "Times New Roman", serif; font-size: 34px; margin: 8px 0 4px; }
  h2 { font-size: 18px; margin: 32px 0 8px; }
  p { color: #C9CEDA; margin: 0 0 12px; }
  .updated { color: #9AA3B8; font-size: 14px; }
  a { color: #5B78FF; }
  footer { margin-top: 40px; color: #9AA3B8; font-size: 14px; }
</style>
</head>
<body>
<main>
<div class="brand">Graduates</div>
<h1>${escape(doc.title)}</h1>
<p class="updated">Last updated ${escape(doc.updated)}</p>
<p>${escape(doc.intro)}</p>
${sections}
<footer>
<p><a href="${LEGAL_CONTACT_URL}">Contact us on GitHub</a> · <a href="${other.href}">${other.label}</a></p>
<p>Market data: <a href="https://www.coingecko.com/en/api/">Powered by Coingecko API</a>.</p>
</footer>
</main>
</body>
</html>`;
}

export function legalResponse(path: string): Response | null {
  const doc = path === '/privacy' ? PRIVACY : path === '/terms' ? TERMS : null;
  if (!doc) return null;
  return new Response(legalPage(doc), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' },
  });
}
