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
    { name: 'PP-OCRv6 (PaddleOCR)', version: 'tiny detector, small recognizer', license: 'Apache-2.0', use: 'The networks that find and read the print on receipt photos, on your device.', url: 'https://github.com/PaddlePaddle/PaddleOCR', copyright: ['Copyright (c) 2016 PaddlePaddle Authors. All Rights Reserved.'],
      note: 'Changed for Tilly: cut down to the characters on US receipts, stored as 8-bit weights, and run by an engine of our own.' },
    { pkg: '@supabase/supabase-js', name: 'Supabase JavaScript client', use: 'Signs you in and keeps your receipts in sync.', url: 'https://github.com/supabase/supabase-js',
      parts: ['@supabase/auth-js', '@supabase/postgrest-js', '@supabase/realtime-js', '@supabase/storage-js', '@supabase/functions-js'] },
    { pkg: '@capacitor/core', name: 'Capacitor', use: 'Connects the app to your phone.', url: 'https://capacitorjs.com' },
    { pkg: 'qrcode-generator', name: 'QR Code Generator', use: 'Draws the QR codes for family and invite codes.', url: 'https://github.com/kazuhikoarase/qrcode-generator',
      copyright: ['Copyright (c) 2009 Kazuhiko Arase'], note: 'The word "QR Code" is a registered trademark of DENSO WAVE INCORPORATED.' },
  ] },
  { title: 'Fonts', items: [
    { name: 'Imbue', license: 'OFL-1.1', use: 'The tall letters and numbers.', url: 'https://github.com/Etcetera-Type-Co/Imbue', copyright: ['Copyright 2020 The Imbue Project Authors'] },
    { name: 'Public Sans', license: 'OFL-1.1', use: 'Everything else you read.', url: 'https://github.com/uswds/public-sans', copyright: ['Copyright 2015 The Public Sans Project Authors'] },
    { name: 'DM Mono', license: 'OFL-1.1', use: 'The type on paper receipts and codes.', url: 'https://github.com/googlefonts/dm-mono', copyright: ['Copyright 2020 The DM Mono Project Authors'] },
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
  MIT: ['MIT License', 'mit'], 'Apache-2.0': ['Apache License 2.0', 'apache'], 'MPL-2.0': ['Mozilla Public License 2.0', 'mpl'], 'OFL-1.1': ['SIL Open Font License 1.1', 'ofl'],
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
  'Apache-2.0': ['Apache License 2.0', 'apache', '', readFileSync(new URL('scripts/third-party/apache-2.0.txt', root), 'utf8')],
  'MPL-2.0': ['Mozilla Public License 2.0', 'mpl', '', licenseFile('@capgo/native-purchases')],
  'OFL-1.1': ['SIL Open Font License 1.1', 'ofl', 'Each font above is under this license, with the copyright notice shown with it.', readFileSync(new URL('scripts/third-party/ofl.txt', root), 'utf8')],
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
<meta name="theme-color" content="#0a2118">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="icon-192.png" type="image/png">
<script src="boot.js"></script>
<script src="docs.js"></script>
<link rel="stylesheet" href="docs.css">
</head>
<body>
<main>
  <div class="top"><a class="brand" href="./">Tilly</a><a href="./">Back to Tilly</a></div>
  <h1>Open-source licenses</h1>
  <p class="updated">Tilly is built with the open-source software below. Thank you to everyone who makes it.</p>

${sections}

  <h2>Phone platform libraries</h2>
  <p>The Android app also includes AndroidX and Kotlin libraries (Apache License 2.0), plus Google ML Kit and the Google Play Billing Library, which are covered by Google's own terms. The iPhone app uses Apple's system frameworks.</p>

${textBlocks}
</main>
</body>
</html>
`;
writeFileSync(new URL('licenses.html', root), html);
console.log(`Wrote licenses.html (${groups.reduce((n, g) => n + g.items.length, 0)} projects)`);
