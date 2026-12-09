// Generates the Graduates logo SVGs and app icon PNGs.
// Usage: node make-brand.js <repo-root>
const fs = require('fs');
const path = require('path');
const { Resvg } = require('@resvg/resvg-js');

const repo = process.argv[2];
const brandDir = path.join(repo, 'brand');
const imgDir = path.join(repo, 'apps/mobile/assets/images');
fs.mkdirSync(brandDir, { recursive: true });

const C = {
  ink: '#0B0D17',
  blue: '#3557FF',
  blueLight: '#5B78FF',
  blueDeep: '#1F37C4',
  gold: '#FFC83D',
  white: '#FFFFFF',
};

// The mark in a 512 box: a mortarboard whose tassel ends in a candlestick.
// Bounding box is about x 70..442, y 120..400 (centre 256, 260).
function mark(fill) {
  const f = fill
    ? { top: fill, bottom: fill, cap: fill, gold: fill }
    : { top: C.blueLight, bottom: C.blue, cap: C.blueDeep, gold: C.gold };
  return `
  <path d="M150 226 L150 300 Q256 350 362 300 L362 226 Z" fill="${f.cap}"/>
  <polygon points="256,125 436,200 76,200" fill="${f.top}"/>
  <polygon points="76,200 436,200 256,275" fill="${f.bottom}"/>
  <path d="M256 200 L400 232 L400 268" fill="none" stroke="${f.gold}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <line x1="400" y1="276" x2="400" y2="398" stroke="${f.gold}" stroke-width="8" stroke-linecap="round"/>
  <rect x="381" y="300" width="38" height="72" rx="8" fill="${f.gold}"/>
  <circle cx="256" cy="200" r="12" fill="${f.gold}"/>`;
}

function placed(size, scale, fill) {
  const tx = size / 2 - 256 * scale;
  const ty = size / 2 - 260 * scale;
  return `<g transform="translate(${tx.toFixed(2)} ${ty.toFixed(2)}) scale(${scale})">${mark(fill)}</g>`;
}

const svg = (size, body, bg) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
  (bg ? `<rect width="${size}" height="${size}" fill="${bg}"/>` : '') +
  body +
  `</svg>`;

function png(svgText, outPath, width) {
  const r = new Resvg(svgText, { fitTo: { mode: 'width', value: width }, background: 'rgba(0,0,0,0)' });
  fs.writeFileSync(outPath, r.render().asPng());
}

// Source SVGs kept in the repo
const markSvg = svg(512, placed(512, 1, null));
fs.writeFileSync(path.join(brandDir, 'logo-mark.svg'), markSvg);
const iconSvg = svg(1024, placed(1024, 1.75, null), C.ink);
fs.writeFileSync(path.join(brandDir, 'app-icon.svg'), iconSvg);

// App and store icons
png(iconSvg, path.join(brandDir, 'icon-1024.png'), 1024);
png(iconSvg, path.join(brandDir, 'store-icon-512.png'), 512);
png(iconSvg, path.join(imgDir, 'icon.png'), 1024);
png(svg(512, placed(512, 0.8, null)), path.join(imgDir, 'android-icon-foreground.png'), 512);
png(svg(512, '', C.ink), path.join(imgDir, 'android-icon-background.png'), 512);
png(svg(432, placed(432, 0.66, C.white)), path.join(imgDir, 'android-icon-monochrome.png'), 432);
png(svg(1024, placed(1024, 1.6, null)), path.join(imgDir, 'splash-icon.png'), 1024);
png(svg(48, placed(48, 0.085, null), C.ink), path.join(imgDir, 'favicon.png'), 48);
console.log('wrote brand/logo-mark.svg, brand/app-icon.svg, icons and splash');
