// Tries the Android app on a real Android system (an emulator, in GitHub Actions) before it goes out. The download has to
// open and stay open. Then, inside the phone's own WebView, the demo, the menu, Android's Back button and the receipt
// scanner have to work. Screenshots go in shots/.
//   node scripts/android-check/check.mjs <the download, signed> <the debug build of the same app>
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [download, debug] = process.argv.slice(2);
const APP = 'io.github.tanishqisawesome.tilly', PORT = 9333, BACK = '4';
// what's printed on the three made-up receipts in receipts.jpg: store | date | items | tax | total
const WANT = ['Corner Cafe | 2026-12-21 | 3 | 0.78 | 13.73', 'Green Grocer | 2026-12-20 | 6 | 0.89 | 26.2', 'Harbor Hardware | 2026-12-19 | 4 | 2.62 | 35.34'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 26 }).trim();
const quietly = (fn) => { try { return fn(); } catch { return ''; } };
const until = async (fn, tries, ms) => { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; await wait(ms); } return ''; };
let fails = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? ' (' + more + ')' : ''}`); if (!ok) fails++; };
mkdirSync('shots', { recursive: true });
const shot = async (name) => { await clearTheWay(); quietly(() => writeFileSync(`shots/${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }))); };
const open = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/.MainActivity`);
const running = () => quietly(() => adb('shell', 'pidof', APP));
const inFront = () => quietly(() => adb('shell', 'dumpsys', 'activity', 'activities')).split('\n').some((l) => /ResumedActivity/.test(l) && l.includes(APP));
// only Tilly's own crashes: other apps on the test phone crash now and then
const crash = () => quietly(() => adb('logcat', '-d', '-b', 'crash')).split('\n').filter((l) => l.includes(`Process: ${APP}`) || l.includes(`>>> ${APP}`)).join('\n').trim();
const froze = () => quietly(() => adb('logcat', '-d')).split('\n').filter((l) => l.includes(`ANR in ${APP}`)).join('\n').trim();
const onScreen = () => quietly(() => adb('shell', 'rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml'));
// The test phone's own apps, like its home screen, sometimes freeze while it starts up. Android's box about that then covers
// Tilly and takes its taps and the Back button, so close the frozen app. If Tilly is the one that froze, leave it: that's a failure.
async function clearTheWay() {
  for (let i = 0; i < 4; i++) {
    const who = (quietly(() => adb('shell', 'dumpsys window')).match(/mCurrentFocus=Window\{[^}]*Application (?:Not Responding|Error): ([\w.]+)/) || [])[1];
    if (!who || who === APP) return;
    console.log(`     (${who} froze on the test phone, so it was closed)`);
    quietly(() => adb('shell', 'am', 'force-stop', who)); await wait(1500);
  }
}
const goBack = async () => { await clearTheWay(); adb('shell', 'input', 'keyevent', BACK); await wait(900); };

// ---------- the download itself, as someone who just installed it ----------
console.log('Android', adb('shell', 'getprop', 'ro.build.version.release'));
quietly(() => adb('uninstall', APP)); // left over when this is a second try
quietly(() => adb('logcat', '-c'));
adb('install', '-r', download);
open();
const first = await until(async () => { await clearTheWay(); return /Snap a receipt/.test(onScreen()) ? 'yes' : ''; }, 25, 2000);
check('the download installs and opens on the welcome screens', !!first);
await wait(6000); await shot('1-first-open');
check('it stays open', !!running() && inFront() && !crash() && !froze(), (crash() + froze()).slice(0, 400));
adb('uninstall', APP);

// ---------- the same app, built so its WebView can be looked into ----------
adb('install', '-r', debug);
open();
const pid = await until(running, 20, 1000);
const socket = await until(() => (quietly(() => adb('shell', 'cat', '/proc/net/unix')).includes(`webview_devtools_remote_${pid}`) ? 'yes' : ''), 30, 1000);
check('its WebView starts', !!socket);
adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
const target = await until(async () => { try { return (await (await fetch(`http://localhost:${PORT}/json`)).json()).find((t) => t.type === 'page' && /localhost/.test(t.url)); } catch { return ''; } }, 30, 1000);
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not connect to the WebView')); });
let id = 0; const waiting = new Map(), errors = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
  else if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push((d.exception?.description || d.text).split('\n')[0]); }
};
const send = (method, params = {}) => new Promise((ok) => { waiting.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
const run = async (js) => {
  const { result } = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error((result.exceptionDetails.exception?.description || result.exceptionDetails.text).split('\n')[0]);
  return result.result.value;
};
const tap = async (sel, ms = 900) => { await run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) throw new Error('nothing at ' + ${JSON.stringify(sel)}); e.click(); })()`); await wait(ms); };
const step = async (name, fn) => { try { await fn(); } catch (e) { check(name, false, e.message); } };
await send('Runtime.enable');
await until(() => run('document.readyState === "complete" && !!window.Scan'), 30, 1000);
console.log('WebView', await run('(navigator.userAgent.match(/Chrome\\/[\\d.]+/) || [""])[0]'), await run('`${innerWidth}x${innerHeight} at ${devicePixelRatio}`'));

await step('the demo', async () => {
  check('it knows it is the Android app', await run('window.Capacitor?.isNativePlatform() === true && Capacitor.getPlatform() === "android"'));
  await run('document.getElementById("intro-skip")?.click()'); await wait(800);
  await tap('#try-demo', 3500);
  await run('document.querySelectorAll(".sheet-bg:not([hidden]) [data-close]").forEach((x) => x.click())'); await wait(2500);
  const seal = await run(`(() => { const c = document.querySelector('.seal-box canvas'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i]) n++; return n; })()`);
  check("the month's seal is drawn", seal > 500, seal + ' points');
  const fonts = await run('[...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["\']/g, "")).join()');
  check('its fonts load', /Imbue/.test(fonts) && /Public Sans/.test(fonts), fonts);
  check('nothing is wider than the screen', await run('document.documentElement.scrollWidth <= innerWidth'));
  await shot('2-home');
});
const titles = () => run(`[...document.querySelectorAll('#side [data-nav], #side [data-menu]')].filter((e) => getComputedStyle(e).visibility !== 'hidden').map((e) => e.textContent.trim()).join()`);
const isOpen = () => run(`document.getElementById('side').classList.contains('open')`);
await step('the menu', async () => {
  await tap('#open-menu'); await shot('3-menu');
  check('the menu shows its titles', (await titles()) === 'Home,Receipts,Returns & warranties,Plan,Insights,Settings', await titles());
  await tap('[data-menu="plan"]'); await shot('4-plan-menu');
  check('Plan opens its own menu', (await titles()) === 'Budgets,Savings goals,Subscriptions', await titles());
  await goBack();
  check("Android's Back goes to the titles", (await isOpen()) && (await titles()).startsWith('Home,'), await titles());
  await goBack();
  check('Back again closes the menu, and the app stays open', !(await isOpen()) && inFront());
});
await step('the scanner', async () => {
  const photo = readFileSync(new URL('receipts.jpg', import.meta.url)).toString('base64');
  const scan = () => run(`(async () => {
    const bytes = Uint8Array.from(atob(${JSON.stringify(photo)}), (c) => c.charCodeAt(0)), t = performance.now();
    const r = await Scan.scan(new File([bytes], 'receipts.jpg', { type: 'image/jpeg' }), {});
    return { s: Math.round((performance.now() - t) / 100) / 10, found: r.receipts.map((x) => [x.store, x.date, x.items.length, x.tax, x.total].join(' | ')).sort() };
  })()`);
  const a = await scan(), b = await scan();
  check('the scanner reads three receipts in one photo', JSON.stringify(a.found) === JSON.stringify(WANT), a.found.join('  /  '));
  console.log(`     first scan ${a.s} s, second ${b.s} s (an emulator, so slower than most phones)`);
  await tap('#open-add', 1500); await shot('5-add');
  check('the add screen offers the camera', await run(`!document.getElementById('sheet-add').hidden && !!document.querySelector('#add-photo')`));
});
check('no errors in the app', !errors.length, errors.slice(0, 5).join(' | '));
check('it never crashed or froze', !!running() && !crash() && !froze(), (crash() + froze()).slice(0, 400));
ws.close();
console.log(fails ? `\n${fails} FAILED` : '\nThe app works on Android.');
process.exit(fails ? 1 : 0);
