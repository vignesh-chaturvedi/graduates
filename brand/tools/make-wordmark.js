// Renders the Graduates wordmark (mark + name in Fraunces SemiBold) for the README and docs.
// Usage: node make-wordmark.js <repo-root>
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const repo = process.argv[2];
const font = path.join(repo, 'apps/mobile/node_modules/@expo-google-fonts/fraunces/600SemiBold/Fraunces_600SemiBold.ttf');
const brandDir = path.join(repo, 'brand');

const mark = `
  <path d="M150 226 L150 300 Q256 350 362 300 L362 226 Z" fill="#1F37C4"/>
  <polygon points="256,125 436,200 76,200" fill="#5B78FF"/>
  <polygon points="76,200 436,200 256,275" fill="#3557FF"/>
  <path d="M256 200 L400 232 L400 268" fill="none" stroke="#FFC83D" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="400" y1="276" x2="400" y2="398" stroke="#FFC83D" stroke-width="8" stroke-linecap="round"/>
  <rect x="381" y="300" width="38" height="72" rx="8" fill="#FFC83D"/>
  <circle cx="256" cy="200" r="12" fill="#FFC83D"/>`;

function wordmark(bg, ink) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300" viewBox="0 0 1200 300">
  <rect width="1200" height="300" fill="${bg}"/>
  <g transform="translate(40 -20) scale(0.62)">${mark}</g>
  <text x="330" y="190" font-family="Fraunces" font-weight="600" font-size="128" fill="${ink}" letter-spacing="-2">Graduates</text>
</svg>`;
}

for (const [name, bg, ink] of [
  ['wordmark-dark', '#0B0D17', '#F2F4FA'],
  ['wordmark-light', '#F7F7F2', '#0B0D17'],
]) {
  const text = wordmark(bg, ink);
  fs.writeFileSync(path.join(brandDir, `${name}.svg`), text);
  const r = new Resvg(text, {
    fitTo: { mode: 'width', value: 1200 },
    font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: 'Fraunces' },
  });
  fs.writeFileSync(path.join(brandDir, `${name}.png`), r.render().asPng());
}
console.log('wrote brand/wordmark-dark and brand/wordmark-light (svg and png)');
