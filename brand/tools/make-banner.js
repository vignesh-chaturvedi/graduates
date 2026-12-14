// Renders the store banner (1200 x 600): the mark, the name, the question the game asks and the
// two calls. Uses the app's own fonts from apps/mobile/node_modules.
// Usage: node make-banner.js <repo-root>   (needs @resvg/resvg-js, as the other brand tools do)
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const repo = process.argv[2];
const fontDir = path.join(repo, 'apps/mobile/node_modules/@expo-google-fonts');
const fonts = [
  path.join(fontDir, 'fraunces/600SemiBold/Fraunces_600SemiBold.ttf'),
  path.join(fontDir, 'inter/400Regular/Inter_400Regular.ttf'),
  path.join(fontDir, 'inter/600SemiBold/Inter_600SemiBold.ttf'),
];

const C = {
  ink: '#0B0D17',
  paper: '#F7F7F2',
  surface: '#151A2E',
  line: '#262C44',
  blue: '#3557FF',
  blueLight: '#5B78FF',
  blueDeep: '#1F37C4',
  gold: '#FFC83D',
  survive: '#19C37D',
  rug: '#FF4D4F',
  muted: '#9AA3B8',
};

// The mark in its 512 box, as in make-brand.js: a mortarboard whose tassel ends in a candlestick.
const mark = `
  <path d="M150 226 L150 300 Q256 350 362 300 L362 226 Z" fill="${C.blueDeep}"/>
  <polygon points="256,125 436,200 76,200" fill="${C.blueLight}"/>
  <polygon points="76,200 436,200 256,275" fill="${C.blue}"/>
  <path d="M256 200 L400 232 L400 268" fill="none" stroke="${C.gold}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="400" y1="276" x2="400" y2="398" stroke="${C.gold}" stroke-width="8" stroke-linecap="round"/>
  <rect x="381" y="300" width="38" height="72" rx="8" fill="${C.gold}"/>
  <circle cx="256" cy="200" r="12" fill="${C.gold}"/>`;

function pill(x, y, w, label, color) {
  return `
  <rect x="${x}" y="${y}" width="${w}" height="56" rx="28" fill="none" stroke="${color}" stroke-width="3"/>
  <text x="${x + w / 2}" y="${y + 37}" text-anchor="middle" font-family="Inter" font-weight="600" font-size="24" letter-spacing="3" fill="${color}">${label}</text>`;
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600" viewBox="0 0 1200 600">
  <defs>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${C.blue}" stop-opacity="0.38"/>
      <stop offset="1" stop-color="${C.blue}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="600" fill="${C.ink}"/>
  <circle cx="290" cy="300" r="300" fill="url(#glow)"/>
  <g transform="translate(40 34) scale(0.98)">${mark}</g>
  <text x="560" y="218" font-family="Fraunces" font-weight="600" font-size="104" letter-spacing="-2" fill="${C.paper}">Graduates</text>
  <text x="564" y="292" font-family="Inter" font-weight="600" font-size="38" fill="${C.gold}">Will it survive its first day?</text>
  <text x="564" y="346" font-family="Inter" font-weight="400" font-size="25" fill="${C.muted}">Five new Solana graduates every 12 hours.</text>
  <text x="564" y="382" font-family="Inter" font-weight="400" font-size="25" fill="${C.muted}">Call each one, then see who was right.</text>
  ${pill(564, 430, 190, 'SURVIVE', C.survive)}
  ${pill(774, 430, 130, 'RUG', C.rug)}
</svg>`;

const out = path.join(repo, 'brand/store-banner-1200x600.png');
const png = new Resvg(svg, {
  fitTo: { mode: 'width', value: 1200 },
  font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'Inter' },
}).render();
fs.writeFileSync(out, png.asPng());
console.log('wrote', out);
