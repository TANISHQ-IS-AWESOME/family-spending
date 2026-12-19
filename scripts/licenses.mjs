// Builds licenses.html: the open-source software inside Tilly, with each project's copyright
// notice and license. Run after changing dependencies: npm run licenses
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const nm = (p) => new URL('node_modules/' + p, root);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pkg = (name) => JSON.parse(readFileSync(nm(name + '/package.json'), 'utf8'));
function licenseFile(name) {
  const dir = nm(name + '/');
  const f = readdirSync(dir).find((x) => /^licen[cs]e/i.test(x));
  return f ? readFileSync(new URL(f, dir), 'utf8') : '';
}
// the copyright lines in a project's own license file, as written there
function copyrights(name) {
  const lines = licenseFile(name).split(/\r?\n/).map((l) => l.replace(/^[\s*#/-]+/, '').trim());
  return [...new Set(lines.filter((l) => /^copyright\b/i.test(l) && !/notice|holders|owner|license/i.test(l)))];
}

// What ships, and where. "web" files are in vendor/ (website and phone apps); "app" ones are only in the phone apps.
const groups = [
  { title: 'In Tilly on the web and in the phone apps', items: [
    { pkg: 'tesseract.js', name: 'Tesseract.js', use: 'Reads the words and prices on receipt photos, on your device.', url: 'https://github.com/naptha/tesseract.js', by: 'Tesseract.js contributors' },
    { pkg: 'tesseract.js-core', name: 'Tesseract.js Core', use: 'The Tesseract OCR engine, built to run in the browser.', url: 'https://github.com/naptha/tesseract.js-core', by: 'Tesseract.js contributors' },
    { name: 'Tesseract OCR', version: '5', license: 'Apache-2.0', use: 'The text recognition engine inside Tesseract.js Core.', url: 'https://github.com/tesseract-ocr/tesseract', by: 'The Tesseract OCR authors' },
    { name: 'Leptonica', license: 'Leptonica', use: 'Image processing inside Tesseract OCR.', url: 'https://github.com/DanBloomberg/leptonica', copyright: ['Copyright (C) 2001-2020 Leptonica. All rights reserved.'] },
    { pkg: '@tesseract.js-data/eng', name: 'English text model (tessdata_best)', license: 'Apache-2.0', use: 'The trained model Tesseract uses to recognize English text.', url: 'https://github.com/tesseract-ocr/tessdata_best', by: 'The Tesseract OCR authors, packaged by the Tesseract.js project' },
    { pkg: 'bmp-js', use: 'Part of Tesseract.js.', url: 'https://github.com/shaozilee/bmp-js' },
    { pkg: 'idb-keyval', use: 'Part of Tesseract.js: keeps the text model saved on your device.', url: 'https://github.com/jakearchibald/idb-keyval' },
    { pkg: 'is-electron', use: 'Part of Tesseract.js.', url: 'https://github.com/cheton/is-electron' },
    { pkg: 'is-url', use: 'Part of Tesseract.js.', url: 'https://github.com/segmentio/is-url', by: 'Segment' },
    { pkg: 'regenerator-runtime', use: 'Part of Tesseract.js.', url: 'https://github.com/facebook/regenerator' },
    { pkg: 'wasm-feature-detect', use: 'Part of Tesseract.js: picks the fastest engine your device supports.', url: 'https://github.com/GoogleChromeLabs/wasm-feature-detect' },
    { pkg: 'zlibjs', use: 'Part of Tesseract.js: unpacks the text model.', url: 'https://github.com/imaya/zlib.js' },
    { pkg: '@supabase/supabase-js', name: 'Supabase JavaScript client', use: 'Signs you in and keeps your receipts in sync.', url: 'https://github.com/supabase/supabase-js',
      parts: ['@supabase/auth-js', '@supabase/postgrest-js', '@supabase/realtime-js', '@supabase/storage-js', '@supabase/functions-js'] },
    { pkg: '@capacitor/core', name: 'Capacitor', use: 'Connects the app to your phone.', url: 'https://capacitorjs.com' },
    { pkg: 'qrcode-generator', name: 'QR Code Generator', use: 'Draws the QR codes for family and invite codes.', url: 'https://github.com/kazuhikoarase/qrcode-generator',
      copyright: ['Copyright (c) 2009 Kazuhiko Arase'], note: 'The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.' },
  ] },
  { title: 'In the iPhone and Android apps', items: [
    { pkg: '@capacitor/ios', name: 'Capacitor for iOS', use: 'Runs Tilly as an iPhone app.', url: 'https://capacitorjs.com' },
    { pkg: '@capacitor/android', name: 'Capacitor for Android', use: 'Runs Tilly as an Android app.', url: 'https://capacitorjs.com' },
    { pkg: '@capacitor/app', name: 'Capacitor App', use: 'Opens invite and family links in the app.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/browser', name: 'Capacitor Browser', use: 'Opens web pages, like subscription settings.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/camera', name: 'Capacitor Camera', use: 'Takes and picks receipt photos.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/local-notifications', name: 'Capacitor Local Notifications', use: 'Reminders: the monthly one, return windows, warranties and renewals.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/network', name: 'Capacitor Network', use: 'Knows when you are offline.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/share', name: 'Capacitor Share', use: 'Shares invites and summaries.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor/haptics', name: 'Capacitor Haptics', use: 'The small taps you feel when you save a receipt or earn a badge.', url: 'https://github.com/ionic-team/capacitor-plugins' },
    { pkg: '@capacitor-community/in-app-review', name: 'Capacitor In-App Review', use: 'Shows the App Store or Google Play rating prompt.', url: 'https://github.com/capacitor-community/in-app-review' },
    { pkg: '@capgo/capacitor-native-biometric', name: 'Capgo Native Biometric', use: 'The Face ID, Touch ID and fingerprint app lock.', url: 'https://github.com/Cap-go/capacitor-native-biometric' },
    { pkg: '@capacitor-mlkit/document-scanner', name: 'Capacitor ML Kit Document Scanner', use: 'Finds and flattens the receipt in a photo on Android.', url: 'https://github.com/capawesome-team/capacitor-mlkit', by: 'Robin Genz' },
    { pkg: '@capgo/native-purchases', name: 'Capgo Native Purchases', use: 'Buys and restores Tilly Pro through the App Store and Google Play.', url: 'https://github.com/Cap-go/capacitor-native-purchases', by: 'Martin Donadieu (Capgo)',
      note: 'Used without changes. Its source code is available at the link above.' },
  ] },
];
const LIC = {
  MIT: ['MIT License', 'mit'], 'Apache-2.0': ['Apache License 2.0', 'apache'], 'MPL-2.0': ['Mozilla Public License 2.0', 'mpl'], Leptonica: ['Leptonica License (BSD-2-Clause)', 'leptonica'],
};
const used = new Set();
function entry(it) {
  const p = it.pkg ? pkg(it.pkg) : {};
  const license = it.license || p.license;
  if (!LIC[license]) throw new Error(`No license text for ${it.pkg || it.name}: ${license}`);
  used.add(license);
  const version = it.version || p.version;
  let cr = it.copyright || (it.pkg ? copyrights(it.pkg) : []);
  for (const part of it.parts || []) cr = cr.concat(copyrights(part));
  cr = [...new Set(cr)];
  const author = typeof p.author === 'string' ? p.author : p.author && p.author.name;
  const by = it.by || (author ? author.replace(/\s*<[^>]*>|\s*\([^)]*\)/g, '') : '');
  const parts = it.parts ? `<p class="small">Includes ${it.parts.map((x) => `${esc(x)} ${esc(pkg(x).version)}`).join(', ')}.</p>` : '';
  return `<li class="item">
      <div class="item-head"><b>${esc(it.name || p.name)}</b>${version ? ` <span class="ver">${esc(version)}</span>` : ''}<a class="lic" href="#${LIC[license][1]}">${esc(LIC[license][0])}</a></div>
      <p>${esc(it.use)}</p>
      ${cr.length ? cr.map((c) => `<p class="cr">${esc(c)}</p>`).join('\n      ') : by ? `<p class="cr">By ${esc(by)}</p>` : ''}
      ${parts}${it.note ? `<p class="small">${esc(it.note)}</p>` : ''}
      <p class="small"><a href="${esc(it.url)}" rel="noopener">${esc(it.url.replace(/^https:\/\//, ''))}</a></p>
    </li>`;
}
const sections = groups.map((g) => `  <h2>${esc(g.title)}</h2>
  <ul class="items">
    ${g.items.map(entry).join('\n    ')}
  </ul>`).join('\n\n');

const mitText = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
// MIT projects all use the standard text; check that, so a project with extra terms isn't missed
for (const g of groups) for (const it of g.items) {
  if (!it.pkg || (it.license || pkg(it.pkg).license) !== 'MIT') continue;
  const t = licenseFile(it.pkg).replace(/\s+/g, ' ');
  if (t && !t.includes('Permission is hereby granted, free of charge')) throw new Error(`${it.pkg} has a non-standard MIT text`);
}
const texts = {
  MIT: ['MIT License', 'mit', 'Each MIT-licensed project above is under this license, with the copyright notice shown with it.', mitText],
  'Apache-2.0': ['Apache License 2.0', 'apache', '', readFileSync(nm('tesseract.js/LICENSE.md'), 'utf8')],
  'MPL-2.0': ['Mozilla Public License 2.0', 'mpl', '', licenseFile('@capgo/native-purchases')],
  Leptonica: ['Leptonica License (BSD-2-Clause)', 'leptonica', '', readFileSync(new URL('scripts/third-party/leptonica-license.txt', root), 'utf8')],
};
const textBlocks = Object.keys(texts).filter((k) => used.has(k)).map((k) => {
  const [title, id, intro, body] = texts[k];
  return `  <h2 id="${id}">${esc(title)}</h2>
  ${intro ? `<p>${esc(intro)}</p>\n  ` : ''}<pre>${esc(body.trim())}</pre>`;
}).join('\n\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Open-source licenses · Tilly</title>
<meta name="description" content="The open-source software Tilly is built with, and its licenses.">
<meta name="theme-color" content="#121216">
<meta name="color-scheme" content="dark">
<link rel="icon" href="icon-192.png" type="image/png">
<script>try{var q=new URLSearchParams(location.search);if(q.get('embed'))document.documentElement.classList.add('embed');if(q.get('theme')==='light')document.documentElement.classList.add('light');}catch(e){}</script>
<style>
:root { --bg: #121216; --panel: #1C1C22; --ink: #F3EFE6; --muted: #A7A298; --line: #2D2D34; --accent: #E8B04B; --soft: #25252C; color-scheme: dark; }
:root.light { --bg: #F3F3F6; --panel: #FFFFFF; --ink: #18181D; --muted: #5B5963; --line: #E0DFE6; --accent: #946510; --soft: #F0F0F4; color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; -webkit-text-size-adjust: 100%; }
main { max-width: 46rem; margin: 0 auto; padding: 28px max(18px, env(safe-area-inset-right)) 56px max(18px, env(safe-area-inset-left)); }
.embed main { padding-top: 4px; }
.top { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 18px; }
.embed .top, .embed h1 { display: none; }
.top a { color: var(--accent); font-weight: 700; text-decoration: none; }
.brand { font-weight: 800; font-size: 1.3rem; letter-spacing: -.03em; color: var(--ink) !important; }
h1 { font-size: clamp(1.8rem, 6vw, 2.4rem); line-height: 1.1; letter-spacing: -.03em; margin: 0 0 6px; }
.updated { color: var(--muted); margin: 0 0 22px; font-size: .92rem; }
h2 { font-size: 1.15rem; margin: 30px 0 10px; letter-spacing: -.01em; scroll-margin-top: 12px; }
a { color: var(--accent); }
.items { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.item { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 12px 16px; }
.item p { margin: 4px 0 0; }
.item-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.ver { color: var(--muted); font-size: .88rem; }
.lic { margin-left: auto; font-size: .82rem; font-weight: 700; text-decoration: none; }
.cr { color: var(--muted); font-size: .9rem; }
.small { font-size: .85rem; color: var(--muted); overflow-wrap: anywhere; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 14px 16px; font-size: .78rem; line-height: 1.5; color: var(--muted); }
</style>
</head>
<body>
<main>
  <div class="top"><a class="brand" href="./">Tilly</a><a href="./">Back to Tilly</a></div>
  <h1>Open-source licenses</h1>
  <p class="updated">Tilly is built with the open-source software below. Thank you to everyone who makes it.</p>

${sections}

  <h2>Fonts</h2>
  <ul class="items">
    <li class="item"><div class="item-head"><b>Bricolage Grotesque, Figtree and DM Mono</b><a class="lic" href="https://openfontlicense.org" rel="noopener">SIL Open Font License 1.1</a></div>
      <p>The typefaces Tilly is set in, loaded from Google Fonts.</p></li>
  </ul>

  <h2>Phone platform libraries</h2>
  <p>The Android app also includes AndroidX and Kotlin libraries (Apache License 2.0), plus Google ML Kit and the Google Play Billing Library, which are covered by Google's own terms. The iPhone app uses Apple's system frameworks.</p>

${textBlocks}
</main>
</body>
</html>
`;
writeFileSync(new URL('licenses.html', root), html);
console.log(`Wrote licenses.html (${groups.reduce((n, g) => n + g.items.length, 0)} projects)`);
