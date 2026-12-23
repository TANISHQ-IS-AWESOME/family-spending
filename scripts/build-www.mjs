// Gathers the web app's files into www/ for Capacitor (the phone app).
// The web version on GitHub Pages is served straight from the repo root, so the
// same files power both. Run: npm run build
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url);
const www = new URL('../www/', import.meta.url);
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const f of ['index.html', 'boot.js', 'app.css', 'app.js', 'engrave.js', 'scan.js', 'reader.js', 'docs.css', 'docs.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'terms.html', 'privacy.html', 'licenses.html']) {
  cpSync(new URL(f, root), new URL(f, www));
}
for (const d of ['vendor/', 'fonts/']) cpSync(new URL(d, root), new URL(d, www), { recursive: true });
// Which store this build is for: "direct" (our own download, pays with Stripe) or "play" (Google Play
// Billing). iPhone builds always use the App Store, whatever this says. Set it with TILLY_CHANNEL=play.
const channel = process.env.TILLY_CHANNEL === 'play' ? 'play' : 'direct';
const page = new URL('index.html', www);
// The website's content security policy stays on the web: Capacitor adds its own script to the page in the phone app.
writeFileSync(page, readFileSync(page, 'utf8')
  .replace(/<!--csp-->[\s\S]*?<!--\/csp-->\n?/, '')
  .replace('<!--tilly-channel-->', `<script>window.TILLY_CHANNEL = ${JSON.stringify(channel)};</script>`));
console.log(`Built www/ (${channel})`);
