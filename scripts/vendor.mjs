// Copies third-party libraries out of node_modules into vendor/, so the web app and
// the phone app load them locally (works offline, no CDN needed). Run: npm run vendor
// vendor/reader/ is the receipt reader. engine/build.sh makes that one.
import { cpSync, mkdirSync } from 'node:fs';
const nm = (p) => new URL('../node_modules/' + p, import.meta.url);
const out = (p) => new URL('../vendor/' + p, import.meta.url);
mkdirSync(out(''), { recursive: true });
const files = [
  ['@supabase/supabase-js/dist/umd/supabase.js', 'supabase.js'],
  ['@capacitor/core/dist/capacitor.js', 'capacitor.js'],
  ['qrcode-generator/qrcode.js', 'qrcode.js'],
];
for (const [from, to] of files) cpSync(nm(from), out(to));
console.log(`Copied ${files.length} files into vendor/`);
