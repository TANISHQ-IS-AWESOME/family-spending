/* Tilly — who spent what. Accounts and data live in Supabase; each account only sees its own rows. */
(() => {
  'use strict';
  const SUPABASE_URL = 'https://uvbadnjcisuzgypzqyub.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_Lq6n-ZvzHKyYWGkEHp2EFw_jW2hU4HE';
  const ACCOUNT_FN = SUPABASE_URL + '/functions/v1/account';
  const BILLING_FN = SUPABASE_URL + '/functions/v1/billing';
  const APPSTORE_FN = SUPABASE_URL + '/functions/v1/appstore';
  const PLAYSTORE_FN = SUPABASE_URL + '/functions/v1/playstore';
  const COACH_FN = SUPABASE_URL + '/functions/v1/coach';
  const APP_VERSION = '3.0';
  // Pro prices. Stripe charges them in US dollars once card payments are switched on.
  const PRO_PRICE = { month: 2.99, year: 24.99 };
  const FREE_PROFILES = 3, FREE_GOALS = 1;
  // Password-reset and invite links always open the web version, which works on any device.
  const RESET_URL = 'https://tanishq-is-awesome.github.io/family-spending/';
  const WEB_URL = RESET_URL;
  // The Android app, straight from us: the newest GitHub release's tilly.apk
  const RELEASE_API = 'https://api.github.com/repos/TANISHQ-IS-AWESOME/family-spending/releases/latest';
  // ---------- phone app (Capacitor) ----------
  const Cap = window.Capacitor;
  const NATIVE = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const PLATFORM = NATIVE ? Cap.getPlatform() : 'web';
  const plugin = (name) => (NATIVE && Cap.registerPlugin ? Cap.registerPlugin(name) : null);
  const Camera = plugin('Camera'), Notes = plugin('LocalNotifications'), Network = plugin('Network'), DocScanner = PLATFORM === 'android' ? plugin('DocumentScanner') : null;
  if (NATIVE) document.documentElement.classList.add('native', 'platform-' + PLATFORM);
  // Where this copy of Tilly came from decides how Pro is paid for. Apps from the App Store and Google Play
  // use the store's own in-app purchase, as Apple and Google require. The website and the Android app
  // from our site use Stripe Checkout: Apple Pay, Google Pay or any credit or debit card.
  const STORE = PLATFORM === 'ios' ? 'appstore' : PLATFORM === 'android' && window.TILLY_CHANNEL === 'play' ? 'play' : 'stripe';
  const IAP = STORE === 'stripe' ? null : plugin('NativePurchases');
  const Browser = plugin('Browser'), Share = plugin('Share');
  document.documentElement.classList.add('store-' + STORE);

  // ---------- tiny helpers ----------
  const $ = (id) => document.getElementById(id);
  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'c') e.style.setProperty('--c', v);
      else if (k === 'style') { for (const [n, x] of Object.entries(v)) { if (n.startsWith('--')) e.style.setProperty(n, x); else e.style[n] = x; } }
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k in e && !k.startsWith('aria')) e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) e.append(kid);
    return e;
  }
  const ICONS = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1z"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    insights: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
    profiles: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M17.5 14.8c2 .7 3.5 2.4 3.5 5.2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/>',
    cart: '<path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 7H6"/><circle cx="9" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>',
    bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    fork: '<path d="M7 3v8a2 2 0 0 0 2 2v8"/><path d="M11 3v8a2 2 0 0 1-2 2"/><path d="M17 3c-2 1-3 3.5-3 6s1 4 3 4v8"/>',
    bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h4"/>',
    car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M4 16h16v3H4z"/>',
    wrench: '<path d="M14.5 5.5a4 4 0 0 0-5.2 5.2L4 16l4 4 5.3-5.3a4 4 0 0 0 5.2-5.2l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    repeat: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h16"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
    up: '<path d="M7 14l5-5 5 5"/>',
    down: '<path d="M7 10l5 5 5-5"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    star: '<path d="M12 3.5l2.5 5.3 5.8.7-4.3 4 1.1 5.8L12 16.4l-5.1 2.9L8 13.5l-4.3-4 5.8-.7z"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r="1.1"/>',
    piggy: '<ellipse cx="12" cy="6.5" rx="7" ry="2.6"/><path d="M5 6.5v4.4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6.5"/><path d="M5 10.9v4.4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4.4"/><path d="M5 15.3v2.2c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-2.2"/>',
    tag: '<path d="M3.5 12.2V4.5h7.7l9.3 9.3-7.7 7.7z"/><circle cx="7.8" cy="8.8" r="1.4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.4 2.4c-.7.3-1 .8-1 1.5v.6"/><path d="M12 17v.2"/>',
    gift: '<rect x="3.5" y="8.5" width="17" height="4" rx="1"/><path d="M5 12.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5"/><path d="M12 8.5V21"/><path d="M12 8.5C10.6 5 6.5 4.6 6.5 7s3.5 1.5 5.5 1.5zM12 8.5c1.4-3.5 5.5-3.9 5.5-1.5s-3.5 1.5-5.5 1.5z"/>',
    share: '<path d="M12 3v12"/><path d="M8 7l4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.2"/><path d="M11 18.5h2"/>',
    coach: '<path d="M20 11.5a7.5 7.5 0 0 1-11 6.6L4 19.5l1.4-4.6A7.5 7.5 0 1 1 20 11.5z"/><path d="M12.5 8l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    family: '<circle cx="9" cy="7.5" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17.5" cy="10" r="2.2"/><path d="M16 14.6a4.6 4.6 0 0 1 5.5 4.4"/>',
    send: '<path d="M12 19V5"/><path d="M6 11l6-6 6 6"/>',
    map: '<path d="M9 4.5l-5 2v13l5-2 6 2 5-2v-13l-5 2z"/><path d="M9 4.5v13M15 6.5v13"/>',
    doc: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.6 6.6l8.4 6.4 8.4-6.4"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
    download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.2"/>',
    store: '<path d="M4 9l1.6-5h12.8L20 9M4 9h16v11H4zM9.5 20v-6h5v6"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    trend: '<path d="M4 17l6-6 4 4 6-7"/><path d="M15 8h5v5"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.2 0 1.6-.8 1.3-1.7-.4-1.1.2-2.3 1.5-2.3H17a4 4 0 0 0 4-4c0-5.5-4-10-9-10z"/><circle cx="7.5" cy="11" r="1.2"/><circle cx="10.5" cy="7" r="1.2"/><circle cx="15" cy="7.5" r="1.2"/>',
    shield: '<path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6z"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M18 6l-2.5 2.5M8.5 15.5L6 18"/>',
    chev: '<path d="M9 6l6 6-6 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5h.01"/>',
    menu: '<path d="M3 8.5h18M3 15.5h12"/>',
    seal: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5.6"/><path d="M12 3v3.4M12 17.6V21M3 12h3.4M17.6 12H21M5.6 5.6L8 8M16 16l2.4 2.4M18.4 5.6L16 8M8 16l-2.4 2.4"/>',
    thumbdown: '<path d="M17 4h3v10h-3z"/><path d="M17 14l-4.5 6.5a1.6 1.6 0 0 1-2.9-1.2l.9-4.3H5.6a2 2 0 0 1-2-2.4l1.3-6A2 2 0 0 1 6.9 5H17"/>',
    flame: '<path d="M12 21c-3.6 0-6-2.4-6-5.6 0-3.4 2.6-5.2 3.4-8.4 1.9 1.5 2.7 3.3 2.6 5.1 1.2-.6 2-1.8 2.2-3.3C16.6 10.6 18 13 18 15.4 18 18.6 15.6 21 12 21z"/>',
    flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    dots: '<circle cx="6" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18" cy="12" r="1.4"/>',
  };
  function icon(name) {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
    s.innerHTML = ICONS[name] || ICONS.dots;
    return s;
  }
  document.querySelectorAll('[data-ic]').forEach((n) => n.prepend(icon(n.dataset.ic)));

  const r2 = (x) => Math.round(x * 100) / 100;
  const lsEarly = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const CURRENCIES = ['$', '€', '£', '₹', '¥'];
  const prefs = { currency: CURRENCIES.includes(lsEarly('tilly-currency')) ? lsEarly('tilly-currency') : '$', start: lsEarly('tilly-start') === 'all' ? 'all' : 'latest', reminder: lsEarly('tilly-reminder') === 'on' };
  // ---------- currency ----------
  // Every amount is stored in US dollars. Picking another currency converts what's shown at the
  // latest exchange rate, and amounts typed into the add sheet are converted back to dollars.
  const CUR = { '$': { code: 'USD', dp: 2 }, '€': { code: 'EUR', dp: 2 }, '£': { code: 'GBP', dp: 2 }, '₹': { code: 'INR', dp: 2 }, '¥': { code: 'JPY', dp: 0 } };
  let fx = (() => { try { const v = JSON.parse(lsEarly('tilly-fx') || 'null'); return v && v.rates ? v : null; } catch { return null; } })();
  const fxRate = (sym) => (sym === '$' ? 1 : (fx && fx.rates[CUR[sym].code]) || null);
  const cur = () => (fxRate(prefs.currency) ? prefs.currency : '$');           // falls back to $ until rates arrive
  const rate = () => fxRate(cur());
  const fmtCur = (v, neg = '−') => { const c = CUR[cur()]; return (v < -0.0049 ? neg : '') + cur() + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: c.dp, maximumFractionDigits: c.dp }); };
  const money = (v, neg) => fmtCur(v * rate(), neg);                         // a stored dollar amount, shown in the chosen currency
  const toUsd = (v) => r2(v / rate());                                       // an amount typed in the chosen currency, saved as dollars
  const moneyWhole = (v) => (v < -0.5 ? '−' : '') + cur() + Math.round(Math.abs(v) * rate()).toLocaleString('en-US');
  const unitMoney = (v, unit) => money(v) + (unit === 'lb' ? '/lb' : ' each');
  const inCur = (v) => r2(v * rate());                                       // a dollar amount, in the chosen currency, for form fields
  async function loadRates(force) {
    if (!force && fx && Date.now() - fx.fetched < 12 * 3600e3) return true;
    const codes = Object.values(CUR).map((c) => c.code).filter((c) => c !== 'USD');
    const sources = [
      ['https://api.frankfurter.dev/v1/latest?base=USD&symbols=' + codes.join(','), (j) => ({ rates: j.rates, date: j.date })],
      ['https://open.er-api.com/v6/latest/USD', (j) => ({ rates: j.rates, date: new Date(j.time_last_update_unix * 1000).toISOString().slice(0, 10) })],
    ];
    for (const [url, read] of sources) {
      try {
        const res = await fetch(url, { cache: 'no-store' }); if (!res.ok) continue;
        const got = read(await res.json());
        if (!got.rates || codes.some((c) => !(Number(got.rates[c]) > 0))) continue;
        fx = { rates: Object.fromEntries(codes.map((c) => [c, Number(got.rates[c])])), date: got.date, fetched: Date.now() };
        ls.set('tilly-fx', JSON.stringify(fx));
        return true;
      } catch {}
    }
    return !!fx;
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const fmtDate = (s) => { const [, m, d] = s.split('-').map(Number); return `${MON[m - 1]} ${d}`; };
  const fmtLong = (s) => { const [y, m, d] = s.split('-').map(Number); return `${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MON[m - 1]} ${d}`; };
  const fmtMonth = (k) => { if (k === 'all') return 'All time'; const [y, m] = k.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const sum = (arr, f) => r2(arr.reduce((s, x) => s + Number(x[f] || 0), 0));
  const compact = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : Math.abs(v) >= 1e4 ? Math.round(v / 1e3) + 'k' : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(1).replace(/\.0$/, '') + 'k' : Math.round(v).toString());
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const initial = (s) => ((s || '?').replace(/[^\p{L}\p{N}]/gu, '')[0] || '?').toUpperCase();
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const listNames = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const fmtDay = (ts) => { const d = new Date(ts); return `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() !== new Date().getFullYear() ? ', ' + d.getFullYear() : ''}`; };
  // Item names reduced to something comparable: "Chicken thighs ×2" and "chicken thighs" match.
  const itemKey = (t) => String(t).toLowerCase().replace(/[×x]\s*\d+\s*$/i, '').replace(/\(.*?\)/g, '').replace(/\b\d+(\.\d+)?\s*(oz|lb|lbs|ct|pk|g|kg|ml|l)\b/gi, '').replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const itemQty = (t) => { const m = String(t).match(/[×x]\s*(\d+)\s*$/i); return m ? Number(m[1]) : 1; };
  const itemName = (t) => String(t).replace(/\s*[×x]\s*\d+\s*$/i, '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  // How much was bought, so prices compare fairly: by weight when the receipt shows one, otherwise by count.
  function unitOf(t) {
    const s = String(t), n = itemQty(s), w = s.match(/(\d+(?:\.\d+)?)\s*(lbs?|oz|kg|g)\b/i);
    if (w) {
      const v = parseFloat(w[1]), u = w[2].toLowerCase();
      const lb = u.startsWith('lb') ? v : u === 'oz' ? v / 16 : u === 'kg' ? v * 2.20462 : v / 453.592;
      if (lb > 0) return { qty: lb * n, unit: 'lb' };
    }
    return { qty: n, unit: 'each' };
  }
  // Fees worth avoiding. "Bag" alone counts, but not a product that comes in a bag ("chocolate bag").
  const FEE_RE = /\b(bag (?:charge|fee|tax)|(?:paper|plastic|reusable|grocery|carry ?out|shopping) bags?|delivery (?:fee|charge)|service (?:fee|charge)|convenience fee|small order fee|surcharge|shipping(?: fee| charge)?|late fee|overdraft fee|atm fee|processing fee|booking fee|card fee)\b|^\s*(?:bags?|delivery)\s*(?:[×x]\s*\d+)?\s*$/i;
  // Prices are only compared for goods. Bills, fuel, repairs and restaurant orders change with usage, not price.
  const PRICE_CATS = new Set(['Groceries', 'Shopping', 'Personal', 'Miscellaneous']);
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };
  const groupBy = (rows, f) => { const m = new Map(); for (const r of rows) { const k = r[f]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return m; };
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
  const toast = (msg) => { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), Math.max(2800, String(msg).length * 55)); };
  const reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- profiles & categories ----------
  const COLORS = ['pink', 'blue', 'green', 'orange', 'violet', 'teal', 'gold', 'red'];
  const colorVar = (name) => `var(--p-${COLORS.includes(name) ? name : 'blue'})`;
  const CATS = [
    { name: 'Groceries', c: 'var(--c-groceries)', icon: 'cart' },
    { name: 'Shopping', c: 'var(--c-shopping)', icon: 'bag' },
    { name: 'Personal', c: 'var(--c-personal)', icon: 'heart' },
    { name: 'Food & dining', c: 'var(--c-dining)', icon: 'fork' },
    { name: 'Bills', c: 'var(--c-bills)', icon: 'bill' },
    { name: 'Transportation', c: 'var(--c-transport)', icon: 'car' },
    { name: 'Home & repairs', c: 'var(--c-home)', icon: 'wrench' },
    { name: 'Miscellaneous', c: 'var(--c-misc)', icon: 'dots' },
  ];
  const catInfo = (n) => CATS.find((c) => c.name === n) || CATS[CATS.length - 1];
  const GROCERY_STORES = /(harris teeter|lotte|sprouts|food lion|giant|safeway|whole foods|trader joe|costco|aldi|wegmans|mom'?s|h ?mart|patel|farm|kroger|lidl|publix|grocery|market|shoppers|walmart)/i;
  function guessCategory(item, store) {
    const i = String(item || ''), s = String(store || ''), both = i + ' ' + s;
    if (FEE_RE.test(i) || /(deposit|donation|rounding|\bfee\b)/i.test(i)) return 'Miscellaneous';
    if (/(hvac|plumb|\brepair|water heater|lawn|mowing|roof|contractor|handyman|furnace|appliance|home depot|lowe'?s|pest control)/i.test(both)) return 'Home & repairs';
    if (/(\bbill\b|internet|electric|water bill|gas bill|verizon|comcast|xfinity|at&t|t-mobile|insurance|geico|\brent\b|mortgage|subscription|netflix|spotify|hulu|icloud|dominion)/i.test(both)) return 'Bills';
    if (/(ez ?pass|\btoll|fuel|gasoline|\bexxon|\bshell\b|\bbp\b|sunoco|\buber\b(?! ?eats)|\blyft\b|parking|metro|smartrip|car wash|oil change)/i.test(both)) return 'Transportation';
    if (/(restaurant|cafe|starbucks|dunkin|mcdonald|chipotle|pizza|office|doordash|uber ?eats|grubhub|panera|subway|chick-fil-a|taco bell|wendy|burger)/i.test(s) || /\b(meal|lunch|dinner|breakfast)\b/i.test(i)) return 'Food & dining';
    if (/(henna|shampoo|conditioner|\bsoap\b|lotion|toothpaste|toothbrush|deodorant|razor|makeup|cosmetic|hair ?cut|salon|vitamin|medicine|prescription|pharmacy|eye drops|tylenol|advil|floss|sunscreen|face wash|moisturizer)/i.test(i) || /(cvs|walgreens|ulta|sephora|pharmacy)/i.test(s)) return 'Personal';
    if (/(headphone|earbud|charger|cable|shirt|pants|shoes|socks|sweater|clothes|jacket|\btoy\b|\bbook\b|phone case|electronic|towel|bedsheet|decor|\bgift\b|\bpan\b|peeler|firework)/i.test(i) || /(amazon|target|best buy|macy|tj ?maxx|marshalls|ikea|old navy|kohl)/i.test(s)) return 'Shopping';
    if (GROCERY_STORES.test(s) || /(grocer|supermarket|\bmarket\b|instacart|fresh)/i.test(s) || !s) return 'Groceries';
    if (/\b(milk|eggs?|bread|bananas?|apples?|chicken|beef|pork|fish|salmon|yogurt|cheese|butter|rice|pasta|cereal|oats|flour|sugar|coffee|tea|juice|vegetables?|fruit|lettuce|spinach|tomato(es)?|potato(es)?|onions?|carrots?|berries|grapes|avocados?|tofu|beans)\b/i.test(i)) return 'Groceries';
    return 'Miscellaneous';
  }

  // ---------- state ----------
  let sb = null, session = null, mode = null; // mode: 'remote' | 'demo'
  let profiles = [], purchases = [], taxes = [], subscriptions = [], budgets = [], goals = [], ent = null, loaded = false, loadError = false, imported = true, recoveryAt = null;
  // details that belong to a whole receipt (sp_receipts): note, tags, return-by and warranty dates, and why a scan needs checking
  let rmeta = [];
  let payments = null, demoPro = true, planSeg = 'budgets', insSeg = 'save', setSeg = 'profiles', editingSlip = null, showHiddenTips = false;
  let offline = false, syncing = false, pendingCount = 0;
  let tab = 'home', month = null, filterProfile = 'all', whoRestored = false, query = '', editing = false, storeSort = 'high', heroShown = null;
  const openCats = new Set();
  const profileById = (id) => profiles.find((p) => p.id === id);
  // Profile tabs: Everyone shows the household together; picking a person shows only their spending on
  // every screen. While a person's tab draws, the lists below hold just their rows, and `real` keeps the
  // whole household's (budgets always count from it).
  let real = null;
  const allData = () => real || { profiles, purchases, taxes, subscriptions };
  const scopeId = () => (filterProfile !== 'all' && allData().profiles.some((p) => p.id === filterProfile) ? filterProfile : null);
  function scoped(fn) {
    const id = scopeId();
    if (!id || real) return fn();
    real = { profiles, purchases, taxes, subscriptions };
    profiles = real.profiles.filter((p) => p.id === id);
    purchases = real.purchases.filter((p) => p.profile_id === id);
    taxes = real.taxes.filter((t) => t.profile_id === id);
    subscriptions = real.subscriptions.filter((x) => x.profile_id === id);
    try { return fn(); } finally { ({ profiles, purchases, taxes, subscriptions } = real); real = null; }
  }
  const whoKey = () => 'tilly-who-' + (userId() || mode);
  const pColor = (id) => colorVar((profileById(id) || {}).color);
  const inMonth = (d) => month === 'all' || month == null || (d || '').slice(0, 7) === month;

  // ---------- data: Supabase ----------
  async function fetchAll(table, cols) {
    let out = [], from = 0;
    for (;;) {
      const { data, error } = await sb.from(table).select(cols).order('id').range(from, from + 999);
      if (error) throw error;
      out = out.concat(data);
      if (data.length < 1000) return out;
      from += 1000;
    }
  }
  const ok = ({ error }) => { if (error) throw error; };
  // Offline: every signed-in account keeps a copy of its data on the device, and
  // changes made without a connection wait in an outbox until they can be sent.
  const userId = () => (session && session.user && session.user.id) || null;
  const keyFor = (kind) => `tilly-${kind}-${userId()}`;
  const readJSON = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
  const writeJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = (crypto.getRandomValues(new Uint8Array(1))[0] % 16); return (c === 'x' ? r : (r & 3) | 8).toString(16); }));
  const isNetErr = (e) => !navigator.onLine || /fetch|network|load failed|timed? ?out|offline/i.test(String((e && (e.message || e.details)) || e));
  const outbox = () => readJSON(keyFor('outbox'), []);
  const TABLES = { sp_profiles: 'profiles', sp_purchases: 'purchases', sp_taxes: 'taxes', sp_subscriptions: 'subscriptions', sp_budgets: 'budgets', sp_goals: 'goals', sp_receipts: 'receipts' };
  function applyOp(d, op) {
    const t = TABLES[op.table];
    d[t] = d[t] || [];
    if (op.kind === 'insert') { const have = new Set(d[t].map((x) => x.id)); for (const r of op.rows) if (!have.has(r.id)) d[t].push({ ...r }); }
    else if (op.kind === 'update') d[t] = d[t].map((x) => (x.id === op.id ? { ...x, ...op.patch } : x));
    else if (op.kind === 'delete') {
      d[t] = d[t].filter((x) => x.id !== op.id);
      if (op.table === 'sp_profiles') { d.purchases = d.purchases.filter((x) => x.profile_id !== op.id); d.taxes = d.taxes.filter((x) => x.profile_id !== op.id); d.subscriptions = (d.subscriptions || []).filter((x) => x.profile_id !== op.id); d.budgets = (d.budgets || []).filter((b) => !(b.scope === 'profile' && b.target === op.id)); }
    }
  }
  async function execOp(op) {
    if (op.kind === 'insert') ok(await sb.from(op.table).upsert(op.rows.map(({ created_at, ...r }) => (op.table === 'sp_profiles' ? { ...r, created_at } : r)), { onConflict: 'id', ignoreDuplicates: true }));
    else if (op.kind === 'update') ok(await sb.from(op.table).update(op.patch).eq('id', op.id));
    else if (op.kind === 'delete') ok(await sb.from(op.table).delete().eq('id', op.id));
  }
  // send waiting changes in order; stop at the first network failure and try again later
  async function flush() {
    if (syncing || !sb || !userId() || (session && session.offlineOnly)) { pendingCount = outbox().length; return; }
    syncing = true;
    try {
      let box = outbox(), dropped = 0;
      while (box.length) {
        try { await execOp(box[0]); }
        catch (e) { if (isNetErr(e)) { offline = true; break; } console.error('A saved change was refused', e); dropped++; }
        box = box.slice(1); writeJSON(keyFor('outbox'), box);
      }
      pendingCount = box.length;
      if (dropped) toast(dropped === 1 ? "One change couldn't be saved." : `${dropped} changes couldn't be saved.`);
    } finally { syncing = false; drawOffline(); }
  }
  async function mutate(...ops) {
    const d = readJSON(keyFor('cache'), null) || { profiles, purchases, taxes, subscriptions, budgets, goals, receipts: rmeta, ent, imported, recoveryAt };
    for (const op of ops) applyOp(d, op);
    writeJSON(keyFor('cache'), d);
    writeJSON(keyFor('outbox'), outbox().concat(ops));
    pendingCount = outbox().length;
    await flush();
  }
  const remote = {
    async load() {
      await flush();
      try {
        if (session && session.offlineOnly) throw new Error('offline');
        const [pf, pu, tx, im, rc, su, bu, go, en, rd] = await Promise.all([
          fetchAll('sp_profiles', 'id, name, color, created_at'),
          fetchAll('sp_purchases', 'id, profile_id, date, store, item, price, category, receipt, feel'),
          fetchAll('sp_taxes', 'id, profile_id, date, store, tax, receipt'),
          sb.from('sp_imports').select('user_id').maybeSingle(),
          sb.from('sp_recovery').select('created_at').maybeSingle(),
          fetchAll('sp_subscriptions', 'id, profile_id, name, amount, cadence, start_date, category, active, charged_through, created_at').catch(() => null),
          fetchAll('sp_budgets', 'id, scope, target, amount, created_at').catch(() => null),
          fetchAll('sp_goals', 'id, name, target, saved, due, color, created_at').catch(() => null),
          sb.from('sp_entitlements').select('status, source, plan, current_period_end, cancel_at_period_end, trial_used').maybeSingle(),
          fetchAll('sp_receipts', 'id, receipt, note, tags, return_by, warranty_until, needs_check, created_at').catch(() => null),
        ]);
        const prev = readJSON(keyFor('cache'), {}) || {};
        const d = {
          profiles: pf.sort((a, b) => a.created_at.localeCompare(b.created_at)),
          purchases: pu.map((x) => ({ ...x, price: Number(x.price) })),
          taxes: tx.map((x) => ({ ...x, tax: Number(x.tax) })),
          subscriptions: su ? su.map((x) => ({ ...x, amount: Number(x.amount) })).sort((a, b) => a.created_at.localeCompare(b.created_at)) : prev.subscriptions || [],
          imported: im && !im.error ? !!im.data : !!prev.imported,
          recoveryAt: rc && !rc.error ? (rc.data ? rc.data.created_at : null) : prev.recoveryAt || null,
          budgets: bu ? bu.map((x) => ({ ...x, amount: Number(x.amount) })) : prev.budgets || [],
          goals: go ? go.map((x) => ({ ...x, target: Number(x.target), saved: Number(x.saved) })).sort((a, b) => a.created_at.localeCompare(b.created_at)) : prev.goals || [],
          receipts: rd ? rd.map((x) => ({ ...x, tags: x.tags || [] })) : prev.receipts || [],
          ent: en && !en.error ? en.data || null : prev.ent || null,
        };
        for (const op of outbox()) applyOp(d, op); // changes still on their way
        writeJSON(keyFor('cache'), d);
        offline = false;
        return d;
      } catch (e) {
        const d = readJSON(keyFor('cache'), null);
        if (d && isNetErr(e)) { offline = true; return d; }
        throw e;
      }
    },
    async addProfile(name, color) { await mutate({ kind: 'insert', table: 'sp_profiles', rows: [{ id: uuid(), name, color, created_at: new Date().toISOString() }] }); },
    async updateProfile(id, name, color) { await mutate({ kind: 'update', table: 'sp_profiles', id, patch: { name, color } }); },
    async deleteProfile(id) { await mutate({ kind: 'delete', table: 'sp_profiles', id }); },
    async addReceipt(rec) { await mutate(...receiptOps(rec)); },
    async replaceReceipt(old, rec) { await mutate(...dropOps(old), ...receiptOps({ ...rec, receipt: rec.receipt || old.receipt })); },
    async deleteReceipt(old) { await mutate(...dropOps(old), ...metaDropOps(old)); },
    async deletePurchase(id) { await mutate({ kind: 'delete', table: 'sp_purchases', id }); },
    async deleteTax(id) { await mutate({ kind: 'delete', table: 'sp_taxes', id }); },
    async setCategory(id, category) { await mutate({ kind: 'update', table: 'sp_purchases', id, patch: { category } }); },
    async setFeel(id, feel) { await mutate({ kind: 'update', table: 'sp_purchases', id, patch: { feel } }); },
    async setMeta(rid, patch) { await mutate(metaOp(rid, patch)); },
    async assignReceipt(s, rid) { await mutate(...assignOps(s, rid)); },
    async addSub(row) { await mutate({ kind: 'insert', table: 'sp_subscriptions', rows: [{ id: uuid(), created_at: new Date().toISOString(), charged_through: null, ...row }] }); },
    async updateSub(id, patch) { await mutate({ kind: 'update', table: 'sp_subscriptions', id, patch }); },
    async deleteSub(id) { await mutate({ kind: 'delete', table: 'sp_subscriptions', id }); },
    async charge(due, through) {
      await mutate(...due.map(({ sub, dates }) => ({ kind: 'insert', table: 'sp_purchases', rows: dates.map((date) => chargeRow(sub, date)) })),
        ...due.map(({ sub }) => ({ kind: 'update', table: 'sp_subscriptions', id: sub.id, patch: { charged_through: through } })));
    },
    async saveBudget(b) {
      if (b.id) await mutate({ kind: 'update', table: 'sp_budgets', id: b.id, patch: { amount: b.amount } });
      else await mutate({ kind: 'insert', table: 'sp_budgets', rows: [{ id: uuid(), scope: b.scope, target: b.target, amount: b.amount, created_at: new Date().toISOString() }] });
    },
    async deleteBudget(id) { await mutate({ kind: 'delete', table: 'sp_budgets', id }); },
    async addGoal(row) { await mutate({ kind: 'insert', table: 'sp_goals', rows: [{ id: uuid(), created_at: new Date().toISOString(), ...row }] }); },
    async updateGoal(id, patch) { await mutate({ kind: 'update', table: 'sp_goals', id, patch }); },
    async deleteGoal(id) { await mutate({ kind: 'delete', table: 'sp_goals', id }); },
    // Pro and support need a connection: they're answered by the server
    async startTrial() { const { data, error } = await sb.rpc('sp_start_trial'); if (error) throw error; return data; },
    async redeemCode(code) { const { data, error } = await sb.rpc('sp_redeem_code', { p_code: code }); if (error) throw error; return data; },
    async referralStatus() { const { data, error } = await sb.rpc('sp_referral_status'); if (error) throw error; return data; },
    async claimReferral(code) { const { data, error } = await sb.rpc('sp_claim_referral', { p_code: code }); if (error) throw error; return data; },
    async family(action, args) { const { data, error } = await sb.rpc('sp_family_' + action, args || {}); if (error) throw error; return data; },
    async sendFeedback(row) { const { error } = await sb.from('sp_feedback').insert(row); if (error) throw error; },
  };
  // A receipt: its items (each can belong to a different person when it's split), its tax (shared out
  // in proportion to what each person's items cost) and one receipt id that ties them to its details.
  const newReceiptId = () => 'r' + uuid().replace(/-/g, '').slice(0, 20);
  function receiptOps({ profile_id, date, store, items, tax, receipt }) {
    receipt = receipt || newReceiptId();
    const rows = items.map((i) => ({ id: uuid(), profile_id: i.profile_id || profile_id, date, store, item: i.item, price: i.price, category: i.category, receipt, ...(i.feel ? { feel: i.feel } : {}) }));
    const ops = [{ kind: 'insert', table: 'sp_purchases', rows }];
    const shares = taxShares(tax, rows, profile_id);
    if (shares.length) ops.push({ kind: 'insert', table: 'sp_taxes', rows: shares.map(([pid, t]) => ({ id: uuid(), profile_id: pid, date, store, tax: t, receipt })) });
    return ops;
  }
  function taxShares(tax, rows, lead) {
    const cents = Math.round((Number(tax) || 0) * 100);
    if (!(cents > 0)) return [];
    const by = new Map();
    for (const r of rows) by.set(r.profile_id, (by.get(r.profile_id) || 0) + Math.max(0, r.price));
    const people = [...by.keys()], base = [...by.values()].reduce((a, b) => a + b, 0);
    if (people.length < 2 || !(base > 0)) return [[people.length ? (people.includes(lead) ? lead : people[0]) : lead, cents / 100]];
    let left = cents;
    const out = people.map((pid) => { const c = Math.floor((cents * by.get(pid)) / base); left -= c; return [pid, c]; });
    out.sort((a, b) => by.get(b[0]) - by.get(a[0]));
    out[0][1] += left; // the odd cents go to whoever spent the most
    return out.filter(([, c]) => c > 0).map(([pid, c]) => [pid, c / 100]);
  }
  const dropOps = (old) => [...old.items.map((i) => ({ kind: 'delete', table: 'sp_purchases', id: i.id })), ...old.taxes.map((t) => ({ kind: 'delete', table: 'sp_taxes', id: t.id }))];
  // a receipt's details row has an id made from its receipt id, so two devices can't make two of them
  const metaFor = (rid) => (rid && rmeta.find((m) => m.receipt === rid)) || null;
  function metaOp(rid, patch) {
    const have = metaFor(rid);
    return have ? { kind: 'update', table: 'sp_receipts', id: have.id, patch }
      : { kind: 'insert', table: 'sp_receipts', rows: [{ id: stableId('meta|' + rid), receipt: rid, note: null, tags: [], return_by: null, warranty_until: null, needs_check: null, created_at: new Date().toISOString(), ...patch }] };
  }
  const metaDropOps = (old) => { const m = metaFor(old.receipt); return m ? [{ kind: 'delete', table: 'sp_receipts', id: m.id }] : []; };
  // older receipts have no receipt id: give their rows one before they get details
  const assignOps = (s, rid) => [...s.items.map((i) => ({ kind: 'update', table: 'sp_purchases', id: i.id, patch: { receipt: rid } })), ...s.taxes.map((t) => ({ kind: 'update', table: 'sp_taxes', id: t.id, patch: { receipt: rid } }))];
  function clearLocalCopy() { try { localStorage.removeItem(keyFor('cache')); localStorage.removeItem(keyFor('outbox')); } catch {} pendingCount = 0; offline = false; }
  function drawOffline() {
    const el = $('offline-banner'); if (!el) return;
    const show = mode === 'remote' && (offline || pendingCount > 0);
    el.hidden = !show;
    if (!show) return;
    el.textContent = offline
      ? (pendingCount ? `Offline. ${plural(pendingCount, 'change')} saved on this device will sync when you're back online.` : "Offline. Showing what's saved on this device.")
      : `Syncing ${plural(pendingCount, 'change')}…`;
  }
  async function backOnline() {
    if (mode !== 'remote' || !sb) return;
    if (session && session.offlineOnly) { try { const { data } = await sb.auth.getSession(); if (data.session) session = data.session; } catch {} }
    await refresh();
  }
  window.addEventListener('online', backOnline);
  window.addEventListener('offline', () => { if (mode === 'remote') { offline = true; drawOffline(); } });
  if (Network) Network.addListener('networkStatusChange', (st) => { if (st.connected) backOnline(); else if (mode === 'remote') { offline = true; drawOffline(); } }).catch(() => {});

  // ---------- subscriptions: schedule ----------
  // Each subscription repeats from its first charge date. When the app loads, every charge that has
  // come due since the last check is added to Receipts, and charged_through moves up to today.
  const CADENCE = { weekly: { word: 'Every week', per: 'wk', mo: 52 / 12 }, monthly: { word: 'Every month', per: 'mo', mo: 1 }, yearly: { word: 'Every year', per: 'yr', mo: 1 / 12 } };
  const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); };
  function occurrence(sub, k) {
    const s = parseIso(sub.start_date);
    if (sub.cadence === 'weekly') { s.setDate(s.getDate() + 7 * k); return iso(s); }
    const months = sub.cadence === 'yearly' ? 12 * k : k, day = s.getDate();
    const d = new Date(s.getFullYear(), s.getMonth() + months, 1);
    d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
    return iso(d);
  }
  // charge dates after `after` (exclusive) up to `to` (inclusive)
  function occurrencesBetween(sub, after, to, limit = 520) {
    const out = [];
    for (let k = 0; k < 5000 && out.length < limit; k++) { const d = occurrence(sub, k); if (d > to) break; if (d > after) out.push(d); }
    return out;
  }
  const lastChecked = (sub) => sub.charged_through || addDays(sub.start_date, -1);
  // the first charge still to come (today counts if it hasn't been added yet)
  function nextCharge(sub) {
    if (!sub.active) return null;
    const y = addDays(iso(new Date()), -1), after = lastChecked(sub) > y ? lastChecked(sub) : y;
    return occurrencesBetween(sub, after, '9999-12-31', 1)[0] || null;
  }
  function dueCharges(profs) {
    const today = iso(new Date()), ids = new Set(profs.map((p) => p.id));
    return subscriptions.filter((s) => s.active && ids.has(s.profile_id)).map((sub) => ({ sub, dates: occurrencesBetween(sub, lastChecked(sub), today) })).filter((x) => x.dates.length);
  }
  // the same charge always gets the same id, so two devices can't add it twice
  function stableId(text) {
    let hex = '';
    for (const seed of [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]) {
      let x = seed >>> 0;
      for (let i = 0; i < text.length; i++) { x ^= text.charCodeAt(i); x = Math.imul(x, 0x01000193) >>> 0; }
      hex += x.toString(16).padStart(8, '0');
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  }
  const chargeRow = (sub, date) => ({ id: mode === 'demo' ? 'c' + sub.id + date : stableId(sub.id + '|' + date), profile_id: sub.profile_id, date, store: sub.name, item: `${sub.name} (${CADENCE[sub.cadence].word.toLowerCase()})`, price: sub.amount, category: sub.category, receipt: 'sub:' + sub.id });
  const isSubCharge = (p) => String(p.receipt || '').startsWith('sub:');

  // ---------- data: demo (made-up sample data, kept in memory only) ----------
  const demoDb = { profiles: [], purchases: [], taxes: [], subscriptions: [], budgets: [], goals: [], receipts: [], n: 0 };
  const did = () => 'd' + (++demoDb.n);
  function seedDemo() {
    demoDb.profiles = []; demoDb.purchases = []; demoDb.taxes = []; demoDb.subscriptions = []; demoDb.budgets = []; demoDb.goals = []; demoDb.receipts = []; demoDb.n = 0; demoPro = true;
    const [maya, jordan, house] = [['Maya', 'pink'], ['Jordan', 'blue'], ['Household', 'green']].map(([name, color], i) => {
      const p = { id: did(), name, color, created_at: '2026-01-0' + (i + 1) }; demoDb.profiles.push(p); return p.id;
    });
    const now = new Date();
    const day = (monthsBack, d) => { const x = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1); const last = monthsBack === 0 ? now.getDate() : new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); x.setDate(Math.max(1, Math.min(d, last))); return iso(x); };
    const receipts = [
      [maya, 0, 2, 'Sprouts', 0.84, [['Blueberries 18 oz', 8.99], ['Organic bananas (2.97 lb)', 2.35], ['Chicken thighs ×2', 29.10], ['Atlantic salmon portion', 13.76], ['Carrot juice ×2', 8.98], ['Bag charge ×2', 0.20]]],
      [jordan, 0, 3, 'Food Lion', 0.18, [['Large white eggs', 2.79], ['Broccoli crowns (1.89 lb)', 4.52], ['Organic spring mix', 2.99], ['Green grapes (2.19 lb)', 3.26], ['Greek yogurt ×2', 6.50]]],
      [maya, 0, 6, 'Chipotle', 0.98, [['Burrito bowl', 13.85]]],
      [jordan, 0, 9, 'Starbucks', 0.46, [['Latte', 6.45]]],
      [house, 0, 7, 'Quick Grocer Delivery', 0.88, [['Organic bananas (2.1 lb)', 2.29], ['Large white eggs', 3.99], ['Whole milk', 4.49], ['Delivery fee', 5.99], ['Service fee', 3.49]]],
      [house, 0, 4, 'City Power & Light', 0, [['Electricity bill', 142.37]]],
      [house, 0, 5, 'Fiber Internet Co', 0, [['Internet bill', 69.00]]],
      [maya, 0, 6, 'Corner Pharmacy', 0.60, [['Eye drops', 14.99], ['Sunscreen', 11.49]]],
      [jordan, 0, 8, 'Shell', 0, [['Gasoline', 46.20]]],
      [house, 0, 9, 'Costco', 2.01, [['Quaker oats ×2', 15.98], ['Sweet potatoes ×6', 35.94], ['Organic blueberries', 11.99], ['Bulk carrots ×2', 12.98], ['Paper towels', 22.99], ['Sweater', 16.99]]],
      [jordan, 0, 10, 'Panera', 0.74, [['Lunch', 12.39]]],
      [maya, 0, 11, 'Target', 2.52, [['Wired headphones', 16.37], ['Phone case', 14.99], ['Shampoo', 8.49]]],
      [house, 0, 12, 'Handy Home Repair', 0, [['Water heater repair', 240.00]]],
      [maya, 1, 4, 'Trader Joe\'s', 0.52, [['Sourdough bread', 4.99], ['Almond flour', 8.99], ['Maple syrup', 16.99], ['Dark chocolate ×3', 8.97], ['Mandarin oranges, 3 lb', 4.97]]],
      [jordan, 1, 7, 'EZ Pass', 0, [['Toll top-up', 35.00]]],
      [house, 1, 9, 'City Power & Light', 0, [['Electricity bill', 131.08]]],
      [house, 1, 9, 'Fiber Internet Co', 0, [['Internet bill', 69.00]]],
      [jordan, 1, 13, 'Lotte Mart', 0.26, [['Sweet potatoes (3.39 lb)', 10.14], ['Green cabbage (5.04 lb)', 2.97], ['Honeyglow pineapple', 6.99], ['Pomegranate', 3.02]]],
      [maya, 1, 18, 'Sprouts', 0.71, [['Mini cucumbers ×2', 5.98], ['Chicken thighs ×4', 56.66], ['Yellow bananas (2.72 lb)', 1.60], ['Rewards discount', -4.00]]],
      [jordan, 1, 22, 'Barber', 0, [['Haircut', 24.00]]],
      [house, 1, 26, 'Costco', 1.33, [['Kirkland chocolate bag', 23.99], ['Greek yogurt ×4', 11.96], ['Chicken thighs ×2', 21.98], ['Laundry detergent', 19.99]]],
      [maya, 1, 15, 'Pizza Place', 1.71, [['Large pizza', 24.50]]],
      [jordan, 1, 3, 'Starbucks', 0.46, [['Latte', 6.45]]],
      [jordan, 1, 20, 'Food Lion', 0.21, [['Large white eggs', 2.49], ['Whole milk', 3.89], ['Greek yogurt ×2', 6.50]]],
      [maya, 2, 5, 'Sprouts', 0.66, [['Chicken thighs ×2', 28.40], ['Blueberries 18 oz', 8.49], ['Large white eggs', 3.79]]],
      [jordan, 2, 9, 'Food Lion', 0.15, [['Large white eggs', 2.29], ['Whole milk', 3.79], ['Organic spring mix', 2.99]]],
      [house, 2, 10, 'City Power & Light', 0, [['Electricity bill', 126.40]]],
      [house, 2, 10, 'Fiber Internet Co', 0, [['Internet bill', 69.00]]],
      [house, 2, 16, 'Costco', 1.12, [['Paper towels', 22.99], ['Bulk carrots ×2', 12.98], ['Quaker oats ×2', 15.98], ['Greek yogurt ×4', 11.96]]],
      [jordan, 2, 19, 'Shell', 0, [['Gasoline', 41.75]]],
      [maya, 2, 23, 'Target', 1.46, [['Throw pillow', 18.99], ['Shampoo', 8.49]]],
      [jordan, 2, 27, 'Panera', 0.74, [['Lunch', 11.89]]],
    ];
    const rids = [];
    for (const [profile_id, back, d, store, tax, items] of receipts) {
      const date = day(back, d), receipt = 'dr' + rids.length;
      rids.push({ receipt, store, date, back });
      for (const [item, price] of items) demoDb.purchases.push({ id: did(), profile_id, date, store, item, price, category: guessCategory(item, store), receipt });
      if (tax) demoDb.taxes.push({ id: did(), profile_id, date, store, tax, receipt });
    }
    // some receipts already have details, so every feature has something to show
    const plus = (date, days) => { const x = parseIso(date); x.setDate(x.getDate() + days); return iso(x); };
    const find = (store, back) => rids.find((r) => r.store === store && r.back === back);
    const meta = (r, patch) => r && demoDb.receipts.push({ id: did(), receipt: r.receipt, note: null, tags: [], return_by: null, warranty_until: null, needs_check: null, created_at: '2026-01-08', ...patch });
    const tgt = find('Target', 0), cst = find('Costco', 0), pan = find('Panera', 0), hhr = find('Handy Home Repair', 0), tj = find("Trader Joe's", 1), qg = find('Quick Grocer Delivery', 0);
    meta(tgt, { return_by: plus(tgt.date, 30), warranty_until: plus(tgt.date, 365), tags: ['Gift'], note: 'Headphones are a gift for Sam' });
    meta(cst, { return_by: plus(cst.date, 90) });
    meta(hhr, { warranty_until: plus(hhr.date, 365), tags: ['Home'], note: 'Repair is guaranteed for a year' });
    meta(pan, { tags: ['Work'] });
    meta(tj, { needs_check: 'total=56.43' });
    meta(qg, { tags: ['Work', 'Reimbursable'] });
    for (const [store, item, feel] of [['Target', 'Wired headphones', 1], ['Target', 'Phone case', -1], ['Costco', 'Sweater', -1], ['Chipotle', 'Burrito bowl', 1], ['Pizza Place', 'Large pizza', -1]]) {
      const x = demoDb.purchases.find((p) => p.store === store && p.item === item); if (x) x.feel = feel;
    }
    for (const [profile_id, name, amount, cadence, back, d, category] of [
      [house, 'Streaming service', 15.49, 'monthly', 3, 3, 'Bills'], [maya, 'Music app', 10.99, 'monthly', 2, 8, 'Bills'],
      [jordan, 'Lunch plan', 12.00, 'weekly', 1, 6, 'Food & dining'], [jordan, 'Cloud storage', 29.99, 'yearly', 11, 20, 'Bills']])
      demoDb.subscriptions.push({ id: did(), profile_id, name, amount, cadence, start_date: day(back, d), category, active: true, charged_through: null, created_at: '2026-01-05' });
    demoDb.budgets = [
      { id: did(), scope: 'total', target: '', amount: 1100, created_at: '2026-01-05' },
      { id: did(), scope: 'category', target: 'Groceries', amount: 320, created_at: '2026-01-05' },
      { id: did(), scope: 'category', target: 'Food & dining', amount: 60, created_at: '2026-01-05' },
      { id: did(), scope: 'profile', target: maya, amount: 250, created_at: '2026-01-06' },
    ];
    const by = (m) => iso(new Date(now.getFullYear(), now.getMonth() + m, 1));
    demoDb.goals = [
      { id: did(), name: 'Summer trip', target: 1800, saved: 640, due: by(7), color: 'teal', created_at: '2026-01-06' },
      { id: did(), name: 'Emergency fund', target: 3000, saved: 2150, due: null, color: 'green', created_at: '2026-01-07' },
    ];
  }
  const demo = {
    async load() { return { profiles: demoDb.profiles.slice(), purchases: demoDb.purchases.map((x) => ({ ...x })), taxes: demoDb.taxes.slice(), subscriptions: demoDb.subscriptions.map((x) => ({ ...x })), budgets: demoDb.budgets.map((x) => ({ ...x })), goals: demoDb.goals.map((x) => ({ ...x })), receipts: demoDb.receipts.map((x) => ({ ...x, tags: (x.tags || []).slice() })) }; },
    async addProfile(name, color) { demoDb.profiles.push({ id: did(), name, color, created_at: new Date().toISOString() }); },
    async updateProfile(id, name, color) { Object.assign(demoDb.profiles.find((p) => p.id === id), { name, color }); },
    async deleteProfile(id) { demoDb.profiles = demoDb.profiles.filter((p) => p.id !== id); demoDb.purchases = demoDb.purchases.filter((p) => p.profile_id !== id); demoDb.taxes = demoDb.taxes.filter((p) => p.profile_id !== id); demoDb.subscriptions = demoDb.subscriptions.filter((p) => p.profile_id !== id); demoDb.budgets = demoDb.budgets.filter((b) => !(b.scope === 'profile' && b.target === id)); },
    async addReceipt(rec) { for (const op of receiptOps(rec)) applyOp(demoDb, op); },
    async replaceReceipt(old, rec) { for (const op of [...dropOps(old), ...receiptOps({ ...rec, receipt: rec.receipt || old.receipt })]) applyOp(demoDb, op); },
    async deleteReceipt(old) { for (const op of [...dropOps(old), ...metaDropOps(old)]) applyOp(demoDb, op); },
    async setFeel(id, feel) { applyOp(demoDb, { kind: 'update', table: 'sp_purchases', id, patch: { feel } }); },
    async setMeta(rid, patch) { applyOp(demoDb, metaOp(rid, patch)); },
    async assignReceipt(s, rid) { for (const op of assignOps(s, rid)) applyOp(demoDb, op); },
    async deletePurchase(id) { demoDb.purchases = demoDb.purchases.filter((p) => p.id !== id); },
    async deleteTax(id) { demoDb.taxes = demoDb.taxes.filter((p) => p.id !== id); },
    async setCategory(id, category) { demoDb.purchases.find((p) => p.id === id).category = category; },
    async addSub(row) { demoDb.subscriptions.push({ id: did(), created_at: new Date().toISOString(), charged_through: null, ...row }); },
    async updateSub(id, patch) { Object.assign(demoDb.subscriptions.find((x) => x.id === id), patch); },
    async deleteSub(id) { demoDb.subscriptions = demoDb.subscriptions.filter((x) => x.id !== id); },
    async charge(due, through) {
      for (const { sub, dates } of due) {
        for (const date of dates) { const r = chargeRow(sub, date); if (!demoDb.purchases.some((x) => x.id === r.id)) demoDb.purchases.push(r); }
        demoDb.subscriptions.find((x) => x.id === sub.id).charged_through = through;
      }
    },
    async saveBudget(b) {
      if (b.id) demoDb.budgets.find((x) => x.id === b.id).amount = b.amount;
      else demoDb.budgets.push({ id: did(), scope: b.scope, target: b.target, amount: b.amount, created_at: new Date().toISOString() });
    },
    async deleteBudget(id) { demoDb.budgets = demoDb.budgets.filter((x) => x.id !== id); },
    async addGoal(row) { demoDb.goals.push({ id: did(), created_at: new Date().toISOString(), ...row }); },
    async updateGoal(id, patch) { Object.assign(demoDb.goals.find((x) => x.id === id), patch); },
    async deleteGoal(id) { demoDb.goals = demoDb.goals.filter((x) => x.id !== id); },
    async startTrial() { demoPro = true; return { ok: true }; },
    async redeemCode() { return { error: 'demo' }; },
    async referralStatus() { return { code: 'DEMO24K', joined: 3, waiting: 1, rewarded: 2, capped: 0, max_rewards: 12, reward_days: 30, needs_receipts: 3, banked_days: 0, claimed: false, can_claim: false }; },
    async claimReferral() { return { error: 'demo' }; },
    async family() { return DEMO_FAM; },
    async sendFeedback() { throw { code: 'demo' }; },
  };
  const db = () => (mode === 'demo' ? demo : remote);

  let lastLoadAt = 0;
  async function refresh() {
    lastLoadAt = Date.now();
    try {
      let d = await db().load();
      subscriptions = d.subscriptions || [];
      const due = dueCharges(d.profiles || []);
      if (due.length) { try { await db().charge(due, iso(new Date())); d = await db().load(); subscriptions = d.subscriptions || []; } catch (e) { console.error('subscription charges', e); } }
      profiles = d.profiles; purchases = d.purchases; taxes = d.taxes; budgets = d.budgets || []; goals = d.goals || []; rmeta = d.receipts || [];
      if (mode === 'remote') { imported = !!d.imported; recoveryAt = d.recoveryAt || null; ent = d.ent || null; }
      loaded = true; loadError = false;
      const months = monthList();
      if (month == null) month = prefs.start === 'all' ? 'all' : months[0] || 'all';
      else if (month !== 'all' && !months.includes(month)) month = months[0] || 'all';
      if (!whoRestored) { whoRestored = true; filterProfile = ls.get(whoKey()) || 'all'; }
      if (filterProfile !== 'all' && !profileById(filterProfile)) filterProfile = 'all';
    } catch (e) {
      console.error(e);
      loadError = true;
    }
    applyAccent();
    render();
    drawOffline();
    scheduleReminder();
    scheduleAlerts();
    setTimeout(checkBadges, 1200);
    if (loaded) afterLoad();
  }
  // months with something in them, newest first (a new account starts on this month)
  const monthList = () => { const m = [...new Set([...purchases, ...taxes].map((x) => (x.date || '').slice(0, 7)).filter(Boolean))].sort().reverse(); return m.length ? m : [thisMonth()]; };

  // ---------- monthly reminder (phone app) ----------
  const REMINDER_ID = 4101;
  async function scheduleReminder() {
    if (!Notes) return;
    try {
      await Notes.cancel({ notifications: [{ id: REMINDER_ID }] });
      if (!prefs.reminder || mode !== 'remote' || !loaded) return;
      const now = new Date(), key = iso(now).slice(0, 7), name = MONTHS[now.getMonth()];
      const ps = purchases.filter((p) => p.date.slice(0, 7) === key), ts = taxes.filter((t) => t.date.slice(0, 7) === key);
      const top = profiles.map((p) => ({ p, t: sum(ps.filter((x) => x.profile_id === p.id), 'price') })).sort((a, b) => b.t - a.t)[0];
      const body = ps.length
        ? `Tilly recorded ${money(r2(sum(ps, 'price') + sum(ts, 'tax')))} for ${name}${top && top.t > 0 && profiles.length > 1 ? `. Top spender: ${top.p.name} (${money(top.t)})` : ''}. Tap to see the breakdown and add any receipts you missed.`
        : `${name} is over. Add any receipts you still have so your totals stay complete.`;
      await Notes.schedule({ notifications: [{
        id: REMINDER_ID, title: `Your ${name} spending`, body,
        schedule: { at: new Date(now.getFullYear(), now.getMonth() + 1, 1, 9, 0, 0), allowWhileIdle: true },
        isExactNotification: false, extra: { tab: 'insights', month: key },
      }] });
    } catch (e) { console.warn('Could not schedule the monthly reminder', e); }
  }
  if (Notes) Notes.addListener('localNotificationActionPerformed', (a) => {
    const ex = a && a.notification && a.notification.extra;
    if (ex && mode === 'remote') { if (ex.month) month = ex.month; setTab(ex.tab || 'insights'); }
  }).catch(() => {});
  async function setReminder(on) {
    if (on && Notes) {
      let st = await Notes.checkPermissions().catch(() => ({ display: 'denied' }));
      if (st.display !== 'granted') st = await Notes.requestPermissions().catch(() => ({ display: 'denied' }));
      if (st.display !== 'granted') { toast("Notifications are off for Tilly. Turn them on in your phone's Settings."); on = false; }
    }
    setPref('reminder', on ? 'on' : 'off'); prefs.reminder = on;
    await scheduleReminder();
    if (on) toast('Reminder set for the 1st of next month');
    render();
  }


  // ---------- RECEIPT DETAILS: return and warranty dates, notes, tags, photos, worth it or regret ----------
  const addYears = (d, n) => { const x = parseIso(d); x.setFullYear(x.getFullYear() + n); return iso(x); };
  const daysLeft = (d) => Math.round((parseIso(d) - parseIso(iso(new Date()))) / 864e5);
  const fmtFull = (d) => fmtDate(d) + (d.slice(0, 4) !== iso(new Date()).slice(0, 4) ? ', ' + d.slice(0, 4) : '');
  const leftText = (d) => { const n = daysLeft(d); return n < 0 ? `ended ${fmtFull(d)}` : n === 0 ? 'last day today' : n === 1 ? '1 day left' : n < 60 ? `${n} days left` : `until ${fmtFull(d)}`; };
  const TAGS = ['Work', 'Gift', 'Tax-deductible', 'Reimbursable', 'Home'];
  const allTags = () => [...new Set([...TAGS, ...rmeta.flatMap((m) => m.tags || [])])];
  // Why a scan needs a second look, saved as short codes: "date,store,total=45.10"
  function checkReasons(code, s) {
    const out = [];
    for (const part of String(code || '').split(',').filter(Boolean)) {
      const [k, v] = part.split('=');
      if (k === 'date') out.push("No date was found on the receipt, so it's dated the day you scanned it.");
      else if (k === 'store') out.push("The store's name wasn't found.");
      else if (k === 'total') out.push(`The receipt's total says ${money(Number(v))}, but the items and tax add up to ${s ? money(r2(sum(s.items, 'price') + sum(s.taxes, 'tax'))) : 'a different amount'}.`);
      else if (k === 'nototal') out.push("The total wasn't found, so the items couldn't be double-checked.");
    }
    return out;
  }
  function slipPills(s) {
    const m = s.meta, out = [];
    if (m && m.needs_check) out.push(h('span', { class: 'pill warn', text: 'To check' }));
    if (m && m.return_by && daysLeft(m.return_by) >= 0) out.push(h('span', { class: 'pill' + (daysLeft(m.return_by) <= 7 ? ' hot' : ''), text: 'Return: ' + leftText(m.return_by) }));
    return out;
  }

  // Receipt photos stay on this device, in its own storage, and are never uploaded. The demo keeps them in memory.
  const photoMem = new Map();
  let photoDbP = null;
  function photoStore(mode2, fn) {
    if (!window.indexedDB) return Promise.reject(new Error('no storage'));
    photoDbP = photoDbP || new Promise((res, rej) => {
      const r = indexedDB.open('tilly-photos', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return photoDbP.then((db2) => new Promise((res, rej) => {
      const t = db2.transaction('photos', mode2), req = fn(t.objectStore('photos'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    }));
  }
  const photoKey = (rid) => `${userId() || 'demo'}|${rid}`;
  const photos = {
    get: (rid) => (mode === 'demo' ? Promise.resolve(photoMem.get(rid) || null) : photoStore('readonly', (st) => st.get(photoKey(rid))).then((b) => b || null).catch(() => null)),
    set: (rid, blob) => (mode === 'demo' ? (photoMem.set(rid, blob), Promise.resolve()) : photoStore('readwrite', (st) => st.put(blob, photoKey(rid)))),
    del: (rid) => (mode === 'demo' ? (photoMem.delete(rid), Promise.resolve()) : photoStore('readwrite', (st) => st.delete(photoKey(rid))).catch(() => {})),
    async mine() {
      if (mode === 'demo') return [...photoMem.entries()].map(([k, b]) => [k, b.size || 0]);
      const keys = await photoStore('readonly', (st) => st.getAllKeys()).catch(() => []);
      const pre = (userId() || 'demo') + '|', out = [];
      for (const k of keys) if (String(k).startsWith(pre)) { const b = await photoStore('readonly', (st) => st.get(k)).catch(() => null); out.push([String(k).slice(pre.length), (b && b.size) || 0]); }
      return out;
    },
  };
  // smaller copies: about 1,600 pixels on the long side is plenty to read a receipt
  async function shrinkPhoto(blob) {
    try {
      const url = URL.createObjectURL(blob), img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      return await new Promise((res) => c.toBlob((b) => res(b || blob), 'image/jpeg', 0.72));
    } catch { return blob; }
  }
  const keepPhotos = () => ls.get('tilly-keep-photos') !== 'off';
  let photoUrl = null;
  function openPhoto(blob, title) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(blob);
    $('photo-title').textContent = title || 'Receipt photo';
    $('photo-full').src = photoUrl;
    openSheet('sheet-photo');
  }
  // a photo from the camera or the library, for an existing receipt
  function pickPhoto(source) {
    if (NATIVE && Camera) return nativePhotoBlob(source);
    return new Promise((res) => {
      const inp = h('input', { type: 'file', accept: 'image/*', hidden: true });
      if (source === 'camera') inp.setAttribute('capture', 'environment');
      inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; inp.remove(); res(f || null); });
      document.body.append(inp); inp.click();
    });
  }

  // The receipt's details live with its receipt id. Older receipts get one first.
  async function receiptIdFor(s) {
    const full = fullSlip(s);
    if (full.receipt) return full.receipt;
    const rid = newReceiptId();
    await db().assignReceipt(full, rid);
    return rid;
  }
  async function saveMeta(s, patch, done) {
    try {
      const rid = await receiptIdFor(s);
      await db().setMeta(rid, patch);
      await refresh();
      if (patch.return_by || patch.warranty_until) askAlertsPermission();
      if (done) done(rid);
      return rid;
    } catch (e) { console.error(e); toast("Couldn't save that. Check your connection and try again."); return null; }
  }
  const slipForRid = (rid) => buildSlips(purchases.filter((p) => p.receipt === rid), taxes.filter((t) => t.receipt === rid))[0] || null;

  // Return-by and warranty dates, a note and tags. Used when adding a receipt and in its details.
  function detailFields(st, change, base) {
    const dateRow = (label, key, presets, explain) => {
      const box = h('div', { class: 'df-row' });
      const draw = () => {
        const v = st[key];
        const custom = h('input', { class: 'input df-date', type: 'date', value: v || '', 'aria-label': label + ' date' });
        custom.addEventListener('change', () => { st[key] = custom.value || null; change(key); draw(); });
        const chip = (text, val) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String((v || null) === val), text, onclick: () => { st[key] = val; change(key); draw(); } });
        box.replaceChildren(...[
          h('div', { class: 'df-head' }, h('span', { class: 'step-label', text: label }), v ? h('span', { class: 'df-left' + (daysLeft(v) >= 0 && daysLeft(v) <= 7 ? ' hot' : ''), text: leftText(v) }) : null),
          h('div', { class: 'chips wrap' }, chip('None', null), presets.map(([t, f]) => chip(t, f(base))), custom),
          explain ? h('p', { class: 'fine left', text: explain }) : null].filter(Boolean));
      };
      draw();
      return box;
    };
    const note = h('textarea', { class: 'input df-note', rows: 2, maxLength: 500, placeholder: 'Anything to remember: who it was for, the order number, a serial number…', 'aria-label': 'Note' });
    note.value = st.note || '';
    note.addEventListener('change', () => { st.note = note.value.trim() || null; change('note'); });
    const tagBox = h('div', { class: 'chips wrap tag-pick', role: 'group', 'aria-label': 'Tags' });
    const drawTags = () => {
      const add = h('input', { class: 'input tag-new', type: 'text', maxLength: 24, placeholder: 'New tag', 'aria-label': 'New tag' });
      add.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const t = add.value.trim().replace(/\s+/g, ' '); if (t && !(st.tags || []).includes(t) && (st.tags || []).length < 12) { st.tags = [...(st.tags || []), t]; change('tags'); } drawTags(); } });
      const names = [...new Set([...allTags(), ...(st.tags || [])])];
      tagBox.replaceChildren(...names.map((t) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String((st.tags || []).includes(t)), text: t, onclick: () => {
        st.tags = (st.tags || []).includes(t) ? st.tags.filter((x) => x !== t) : [...(st.tags || []), t].slice(0, 12); change('tags'); drawTags();
      } })), add);
    };
    drawTags();
    return h('div', { class: 'detail-fields' },
      dateRow('Return by', 'return_by', [['14 days', (d) => addDays(d, 14)], ['30 days', (d) => addDays(d, 30)], ['90 days', (d) => addDays(d, 90)]], 'From the purchase date. Check the store\u2019s policy.'),
      dateRow('Warranty until', 'warranty_until', [['1 year', (d) => addYears(d, 1)], ['2 years', (d) => addYears(d, 2)], ['3 years', (d) => addYears(d, 3)]]),
      h('div', { class: 'df-row' }, h('span', { class: 'step-label', text: 'Note' }), note),
      h('div', { class: 'df-row' }, h('span', { class: 'step-label', text: 'Tags' }), tagBox));
  }

  // A receipt's own sheet: its photo, anything to check, return and warranty dates, note, tags,
  // and worth it or regret for each item.
  let rdRid = null, rdUrl = null;
  async function openReceipt(s0) {
    const s = fullSlip(s0);
    rdRid = s.receipt;
    const m = s.meta || {}, total = r2(sum(s.items, 'price') + sum(s.taxes, 'tax'));
    const names = (s.people || [s.profile_id]).map((id) => (profileById(id) || {}).name).filter(Boolean);
    $('rd-title').textContent = s.store || 'Receipt';
    const body = $('rd-body');
    const st = { return_by: m.return_by || null, warranty_until: m.warranty_until || null, note: m.note || null, tags: (m.tags || []).slice() };
    const again = (rid) => { const fresh = rid ? slipForRid(rid) : null; if (fresh && !$('sheet-receipt').hidden) openReceipt(fresh); };
    // changes save one after another, each on the newest copy of the receipt
    let cur = s, chain = Promise.resolve();
    const change = (key) => { const patch = { [key]: key === 'tags' ? st.tags.slice() : st[key] || null };
      chain = chain.then(() => saveMeta(cur, patch, (rid) => { cur = slipForRid(rid) || cur; if (key !== 'note' && key !== 'tags') again(rid); toast('Saved'); })); };
    const photoBox = h('div', { class: 'rd-photo' });
    const parts = [
      h('p', { class: 'rd-sub' }, h('b', { class: 'mono', text: money(total) }), ` · ${fmtLong(s.date)} · ${names.length > 1 ? 'Split: ' : ''}${listNames(names)}`),
      m.needs_check ? h('div', { class: 'check-box' },
        h('strong', null, icon('alert'), 'Tilly wasn\u2019t sure about this scan'),
        h('ul', null, checkReasons(m.needs_check, s).map((t) => h('li', { text: t }))),
        h('div', { class: 'check-actions' },
          h('button', { class: 'btn primary small', type: 'button', text: 'Looks right', onclick: () => saveMeta(s, { needs_check: null }, (rid) => { toast('Marked as checked'); again(rid); }) }),
          h('button', { class: 'btn ghost small', type: 'button', text: 'Edit receipt', onclick: () => { closeSheets(); openAdd(s); } }))) : null,
      photoBox,
      h('section', { class: 'rd-section' }, h('h3', { text: 'Return and warranty' }), detailFields(st, change, s.date)),
      h('section', { class: 'rd-section' }, h('h3', null, 'Worth it?', infoBtn('Mark what was worth the money and what you regret. Your regret spending adds up on Ways to save, so you can spot patterns.', 'About worth it and regret')),
        h('div', { class: 'feel-list' }, s.items.filter((x) => !isSubCharge(x)).map((x) => feelRow(x)))),
      h('div', { class: 'rd-actions' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => { closeSheets(); openAdd(s); } }, icon('edit'), 'Edit receipt'),
        armButton('danger-link', 'Delete receipt', 'Tap again to delete it', async () => { await db().deleteReceipt(s); if (s.receipt) photos.del(s.receipt); closeSheets(); toast('Receipt deleted'); await refresh(); })),
    ];
    body.replaceChildren(...parts.filter(Boolean));
    if ($('sheet-receipt').hidden) openSheet('sheet-receipt');
    // the photo, if there's one on this device
    const blob = s.receipt ? await photos.get(s.receipt) : null;
    if (rdUrl) { URL.revokeObjectURL(rdUrl); rdUrl = null; }
    const addBtns = () => h('div', { class: 'photo-row' },
      h('button', { type: 'button', class: 'drop', onclick: () => attachPhoto(s, 'camera') }, icon('camera'), 'Take photo'),
      h('button', { type: 'button', class: 'drop', onclick: () => attachPhoto(s, 'gallery') }, icon('image'), 'Choose photo'));
    if (blob) {
      rdUrl = URL.createObjectURL(blob);
      photoBox.replaceChildren(h('h3', { text: 'Photo' }),
        h('button', { type: 'button', class: 'rd-thumb', 'aria-label': 'Open the receipt photo', onclick: () => openPhoto(blob, s.store) }, h('img', { src: rdUrl, alt: 'Receipt photo' })),
        h('p', { class: 'fine left' }, 'Saved on this device only. ', armButton('link', 'Remove photo', 'Tap again to remove it', async () => { await photos.del(s.receipt); toast('Photo removed'); again(s.receipt); })));
    } else photoBox.replaceChildren(h('h3', { text: 'Photo' }), addBtns(), h('p', { class: 'fine left', text: 'Keep a photo for returns and warranty claims. It stays on this device and is never uploaded.' }));
  }
  async function attachPhoto(s, source) {
    const blob = await pickPhoto(source);
    if (!blob) return;
    try {
      const rid = await receiptIdFor(s);
      await photos.set(rid, await shrinkPhoto(blob));
      if (!s.receipt) await refresh();
      toast('Photo saved on this device');
      const fresh = slipForRid(rid); if (fresh) openReceipt(fresh);
    } catch { toast("Couldn't save the photo on this device."); }
  }
  function feelRow(x) {
    let feel = x.feel || null;
    const up = h('button', { type: 'button', class: 'feel up', 'aria-pressed': String(feel === 1), onclick: () => set(1) }, icon('heart'), 'Worth it');
    const down = h('button', { type: 'button', class: 'feel down', 'aria-pressed': String(feel === -1), onclick: () => set(-1) }, icon('thumbdown'), 'Regret');
    const set = async (v) => {
      const next = feel === v ? null : v;
      try { await db().setFeel(x.id, next); feel = next; up.setAttribute('aria-pressed', String(feel === 1)); down.setAttribute('aria-pressed', String(feel === -1)); haptic('light'); refresh(); }
      catch { toast("Couldn't save that. Try again."); }
    };
    return h('div', { class: 'feel-row' },
      h('span', { class: 'feel-name' }, h('span', { text: x.item }), h('small', { class: 'mono', text: money(x.price) })),
      h('div', { class: 'feel-btns', role: 'group', 'aria-label': `Was ${x.item} worth it?` }, up, down));
  }

  function photoRow() {
    const status = h('small', { text: 'Counting…' });
    photos.mine().then((list) => {
      const mb = list.reduce((a, [, n]) => a + n, 0) / 1048576;
      status.textContent = list.length ? `${plural(list.length, 'photo')} on this device, ${mb < 0.1 ? 'under 0.1' : mb.toFixed(1)} MB` : 'None on this device yet';
      if (list.length && !row.querySelector('.danger-link')) row.querySelector('.set-ctl').append(armButton('danger-link', 'Delete all', 'Tap again to delete them', async () => {
        for (const [rid] of list) await photos.del(rid);
        toast('Photos deleted from this device'); render();
      }));
    });
    const row = h('div', { class: 'set-row' },
      h('div', { class: 'set-label' }, h('span', { class: 'with-info' }, 'Receipt photos', infoBtn('Photos you keep stay on this device and are never uploaded, so they don\u2019t sync to your other devices or your family, and they aren\u2019t in exports. Deleting a receipt deletes its photo.', 'About receipt photos')), status),
      h('div', { class: 'set-ctl' }, segPick('Keep receipt photos', [['off', 'Off'], ['on', 'Keep']], keepPhotos() ? 'on' : 'off', (k) => { ls.set('tilly-keep-photos', k); render(); })));
    return row;
  }

  // ---------- RETURNS & WARRANTIES ----------
  function viewReturns() {
    const slips = buildSlips(purchases, taxes).filter((x) => x.meta && (x.meta.return_by || x.meta.warranty_until));
    const head = h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Returns & warranties' }));
    if (!slips.length) return [head, h('section', { class: 'card empty-rich' },
      h('span', { class: 'hl-ic', c: 'var(--accent)' }, icon('calendar')),
      h('h2', { text: 'Never miss a return window' }),
      h('p', { class: 'note', text: 'Open any receipt, tap Details, and add a return-by date or a warranty. Tilly lists them here' + (NATIVE ? ' and reminds you before they run out.' : '. In the phone app, it also reminds you before they run out.') }),
      h('button', { class: 'btn primary', onclick: () => setTab('receipts') }, icon('receipt'), 'Go to receipts'))];
    const row = (x, key) => {
      const d = x.meta[key], n = daysLeft(d), total = r2(sum(x.items, 'price') + sum(x.taxes, 'tax'));
      const what = x.items.filter((i) => !isSubCharge(i)).map((i) => i.item);
      return h('button', { type: 'button', class: 'ret-row' + (n < 0 ? ' past' : n <= 7 ? ' hot' : ''), onclick: () => openReceipt(x) },
        h('span', { class: 'ret-days' }, h('b', { text: n < 0 ? '–' : String(n) }), h('small', { text: n < 0 ? 'ended' : n === 1 ? 'day' : 'days' })),
        h('span', { class: 'ret-main' }, h('b', { text: x.store || 'Receipt' }), h('small', { text: `${what[0] || 'Receipt'}${what.length > 1 ? ` and ${what.length - 1} more` : ''}` }),
          h('small', { text: (n < 0 ? 'Ended ' : 'Until ') + fmtFull(d) }),
          h('span', { class: 'sr-only', text: `, ${money(total)}, bought ${fmtFull(x.date)}` })),
        icon('chev'));
    };
    const group = (title, key, info) => {
      const live = slips.filter((x) => x.meta[key] && daysLeft(x.meta[key]) >= 0).sort((a, b) => a.meta[key].localeCompare(b.meta[key]));
      const past = slips.filter((x) => x.meta[key] && daysLeft(x.meta[key]) < 0).sort((a, b) => b.meta[key].localeCompare(a.meta[key]));
      if (!live.length && !past.length) return null;
      return cardI(title, info, live.length ? h('div', { class: 'ret-list' }, live.map((x) => row(x, key))) : h('p', { class: 'empty', text: 'Nothing open right now.' }),
        past.length ? h('details', { class: 'ret-past' }, h('summary', { text: `Ended (${past.length})` }), h('div', { class: 'ret-list' }, past.slice(0, 20).map((x) => row(x, key)))) : null);
    };
    return [head,
      group('Return windows', 'return_by', NATIVE ? 'Tilly reminds you 3 days and 1 day before a return window closes, if reminders are on in Settings.' : 'In the phone app, Tilly reminds you 3 days and 1 day before a return window closes.'),
      group('Warranties', 'warranty_until', NATIVE ? 'Tilly reminds you 30 days and 7 days before a warranty ends.' : 'In the phone app, Tilly reminds you 30 days and 7 days before a warranty ends.')];
  }


  // ---------- NO-SPEND DAYS ----------
  // A no-spend day has nothing bought apart from bills and subscriptions that renew on their own.
  // Days count from the first receipt to today.
  const spendDates = () => new Set(purchases.filter((p) => p.price > 0 && !isSubCharge(p) && catInfo(p.category).name !== 'Bills').map((p) => p.date));
  const firstReceiptDay = () => purchases.filter((p) => !isSubCharge(p)).map((p) => p.date).sort()[0] || null;
  function noSpend(from, to) {
    const firstDay = firstReceiptDay(), today = iso(new Date());
    if (!firstDay) return null;
    const spent = spendDates();
    let d = from < firstDay ? firstDay : from;
    const end = to > today ? today : to;
    let days = 0, free = 0, run = 0, best = 0;
    for (; d <= end; d = addDays(d, 1)) { days++; if (spent.has(d)) run = 0; else { free++; run++; best = Math.max(best, run); } }
    return { days, free, best, current: run };
  }
  function streakNow() { const t = iso(new Date()); return (noSpend(addDays(t, -400), t) || { current: 0 }).current; }
  function calendarCard() {
    const key = month === 'all' ? thisMonth() : month;
    const first = key + '-01', last = `${key}-${String(daysIn(key)).padStart(2, '0')}`, today = iso(new Date());
    const ns = noSpend(first, last), spent = spendDates();
    const amt = new Map();
    for (const p of purchases) if (p.date.slice(0, 7) === key && p.price > 0 && !isSubCharge(p) && catInfo(p.category).name !== 'Bills') amt.set(p.date, (amt.get(p.date) || 0) + p.price);
    const maxAmt = Math.max(1, ...amt.values());
    const startDow = new Date(+key.slice(0, 4), +key.slice(5, 7) - 1, 1).getDay();
    const firstDay = firstReceiptDay() || today;
    const cells = [];
    for (let i = 0; i < startDow; i++) cells.push(h('span', { class: 'cal-cell blank', 'aria-hidden': 'true' }));
    for (let n = 1; n <= daysIn(key); n++) {
      const d = `${key}-${String(n).padStart(2, '0')}`;
      const state = d > today || d < firstDay ? 'none' : spent.has(d) ? 'spent' : 'free';
      const a = amt.get(d) || 0;
      cells.push(h('span', { class: `cal-cell ${state}${d === today ? ' today' : ''}`, title: state === 'spent' ? `${fmtDate(d)}: ${money(a)}` : state === 'free' ? `${fmtDate(d)}: no spending` : fmtDate(d),
        style: state === 'spent' ? { '--amt': String(0.35 + 0.65 * (a / maxAmt)) } : null },
        h('span', { class: 'cal-n', text: String(n) }), state === 'free' ? icon('check') : null));
    }
    return cardI(`No-spend days in ${MONTHS[+key.slice(5, 7) - 1]}`, 'A no-spend day has nothing bought apart from bills and subscriptions. Days before your first receipt don\u2019t count.',
      ns ? h('div', { class: 'cal-stats' },
        h('div', null, h('b', { text: String(ns.free) }), h('small', { text: `of ${plural(ns.days, 'day')}` })),
        h('div', null, h('b', { text: String(ns.best) }), h('small', { text: 'best streak' })),
        h('div', null, h('b', { text: String(key === thisMonth() ? ns.current : 0) }), h('small', { text: 'days in a row now' }))) : null,
      h('div', { class: 'cal-head', 'aria-hidden': 'true' }, ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((x) => h('span', { text: x }))),
      h('div', { class: 'cal', role: 'img', 'aria-label': ns ? `${ns.free} no-spend days in ${fmtMonth(key)}` : 'No receipts yet' }, cells),
      h('div', { class: 'cal-key' }, h('span', null, h('i', { class: 'free' }), 'No spending'), h('span', null, h('i', { class: 'spent' }), 'Spent (fuller is more)')));
  }

  // ---------- BADGES ----------
  // Earned from what's in the account, so they're the same on every device.
  const BADGES = [
    { id: 'first', name: 'First receipt', icon: 'receipt', test: (c) => [c.receipts, 1] },
    { id: 'ten', name: 'Ten receipts', icon: 'receipt', test: (c) => [c.receipts, 10] },
    { id: 'fifty', name: 'Fifty receipts', icon: 'star', test: (c) => [c.receipts, 50] },
    { id: 'hundred', name: 'Receipt keeper', icon: 'star', test: (c) => [c.receipts, 100] },
    { id: 'quiet3', name: 'Three quiet days', icon: 'flame', test: (c) => [c.bestNoSpend, 3], how: 'No spending 3 days in a row' },
    { id: 'quiet7', name: 'No-spend week', icon: 'flame', test: (c) => [c.bestNoSpend, 7], how: 'No spending 7 days in a row' },
    { id: 'months3', name: 'Three months in', icon: 'calendar', test: (c) => [c.months, 3], how: 'Receipts in 3 different months' },
    { id: 'year', name: 'A full year', icon: 'calendar', test: (c) => [c.months, 12], how: 'Receipts in 12 different months' },
    { id: 'budget', name: 'Under budget', icon: 'target', test: (c) => [c.underBudget, 1], how: 'Finish a month under your total budget' },
    { id: 'goal', name: 'Goal reached', icon: 'flag', test: (c) => [c.goalsDone, 1], how: 'Save the full amount for a goal' },
    { id: 'organized', name: 'Organized', icon: 'tag', test: (c) => [c.detailed, 10], how: 'Tags or a note on 10 receipts' },
    { id: 'honest', name: 'Honest reviewer', icon: 'heart', test: (c) => [c.rated, 10], how: 'Mark 10 items worth it or regret' },
    { id: 'returns', name: 'Return ready', icon: 'shield', test: (c) => [c.tracked, 1], how: 'Add a return date or a warranty' },
    { id: 'fair', name: 'Fair share', icon: 'profiles', test: (c) => [c.splits, 1], how: 'Split a receipt between people' },
    { id: 'family', name: 'Family table', icon: 'family', test: (c) => [c.family, 1], how: 'Share Tilly with your family' },
  ];
  function badgeContext() {
    const slips = buildSlips(purchases, taxes).filter((x) => !(x.items.length && x.items.every(isSubCharge)));
    const months = new Set(slips.map((x) => x.date.slice(0, 7)));
    const tb = budgets.find((b) => b.scope === 'total');
    const done = [...months].filter((k) => k < thisMonth());
    const underBudget = tb ? done.filter((k) => r2(sum(purchases.filter((p) => p.date.slice(0, 7) === k), 'price') + sum(taxes.filter((t) => t.date.slice(0, 7) === k), 'tax')) <= tb.amount).length : 0;
    const ns = noSpend('2000-01-01', iso(new Date()));
    return {
      receipts: slips.length, months: months.size, underBudget, bestNoSpend: ns ? ns.best : 0,
      goalsDone: goals.filter((g) => g.saved >= g.target).length,
      detailed: rmeta.filter((m) => (m.tags || []).length || m.note).length,
      rated: purchases.filter((x) => x.feel).length,
      tracked: rmeta.filter((m) => m.return_by || m.warranty_until).length,
      splits: slips.filter((x) => (x.people || []).length > 1).length,
      family: fam && fam.in_family && (fam.members || []).length > 1 ? 1 : 0,
    };
  }
  function badgeList() {
    const c = badgeContext();
    return BADGES.map((b) => { const [have, need] = b.test(c); return { ...b, have: Math.min(have, need), need, earned: have >= need }; });
  }
  // A new badge gets a stamp on screen once. The first time this runs, everything already earned is just noted.
  const badgeKey = () => 'tilly-badges-' + (userId() || mode);
  function checkBadges() {
    if (!loaded || !purchases.length || real) return;
    const earned = badgeList().filter((b) => b.earned).map((b) => b.id), seenRaw = ls.get(badgeKey());
    if (seenRaw == null) { ls.set(badgeKey(), JSON.stringify(earned)); return; }
    let seen = []; try { seen = JSON.parse(seenRaw) || []; } catch {}
    const fresh = earned.filter((id) => !seen.includes(id));
    if (!fresh.length) return;
    ls.set(badgeKey(), JSON.stringify([...new Set([...seen, ...fresh])]));
    stampToast(BADGES.find((b) => b.id === fresh[fresh.length - 1]));
  }
  // draw on a canvas once it's on the page and has a size
  const paintLater = (cv, fn) => { requestAnimationFrame(() => { if (cv.isConnected && cv.clientWidth) fn(cv); }); return cv; };
  const medalData = (id) => { const k = BADGES.findIndex((x) => x.id === id) + 1; return { values: [3 + k % 3, 2 + k % 4 * .4, 1.4], counts: [k, k * 2, k * 3], days: new Array(9 + (k * 5) % 11).fill(1) }; };
  const medal = (b) => h('span', { class: 'badge-stamp', title: b.name }, paintLater(h('canvas', { 'aria-hidden': 'true' }), (cv) => Engrave.stamp(cv, medalData(b.id))), icon(b.icon));
  function stampToast(b) {
    const el = $('stamp');
    $('stamp-name').textContent = b.name;
    el.querySelector('.stamp-ic').replaceChildren(paintLater(h('canvas', { class: 'on-btn' }), (cv) => Engrave.stamp(cv, medalData(b.id), { inks: { ring: new Array(6).fill(getComputedStyle(cv).color), base: getComputedStyle(cv).color, turn: getComputedStyle(cv).color } })), icon(b.icon));
    el.hidden = false; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
    haptic('success');
    clearTimeout(stampToast.t); stampToast.t = setTimeout(() => { el.hidden = true; }, 6000);
  }
  function badgesCard() {
    const list = badgeList(), got = list.filter((b) => b.earned).length;
    return cardI(`${got} of ${list.length} badges`, 'Badges come from what\u2019s in your account, so they show up on every device.',
      h('div', { class: 'badges' }, list.map((b) => h('div', { class: 'badge' + (b.earned ? ' on' : ''), title: b.how || b.name },
        medal(b),
        h('b', { text: b.name }),
        h('small', { text: b.earned ? 'Earned' : b.need > 1 ? `${b.have} of ${b.need}` : b.how || 'Not yet' })))));
  }
  function viewBadges() {
    const ns = streakNow(), first = firstReceiptDay(), best = !ns && first ? noSpend(first, iso(new Date())).best : 0;
    return [
      h('section', { class: 'card streak-hero' },
        h('span', { class: 'streak-flame' + (ns ? ' on' : '') }, icon('flame')),
        h('div', null, h('p', { class: 'streak-num', text: ns ? plural(ns, 'day') : best ? 'No streak right now' : 'No streak yet' }),
          h('p', { class: 'note', text: ns ? 'without spending, counting today so far. Bills don\u2019t break a streak.'
            : best ? `Your best run is ${plural(best, 'day')}. Go a day without buying anything (bills don\u2019t count) to start a new one.`
            : 'Go a day without buying anything (bills don\u2019t count) to start one.' }))),
      calendarCard(),
      badgesCard(),
    ];
  }

  // ---------- WORTH IT OR REGRET ----------
  const feelable = (p) => !isSubCharge(p) && p.price >= 5 && !['Bills', 'Transportation', 'Home & repairs'].includes(catInfo(p.category).name);
  let feelSkipped = new Set();
  function worthCard() {
    const ps = purchases.filter((p) => inMonth(p.date) && feelable(p));
    const regret = ps.filter((p) => p.feel === -1), worth = ps.filter((p) => p.feel === 1);
    const queue = purchases.filter((p) => feelable(p) && !p.feel && !feelSkipped.has(p.id) && catInfo(p.category).name !== 'Groceries')
      .sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price);
    const next = queue[0];
    const rate = async (v) => {
      try { await db().setFeel(next.id, v); haptic('light'); await refresh(); } catch { toast("Couldn't save that. Try again."); }
    };
    return cardI('Worth it?', 'Mark what was worth the money and what you regret. Regret spending is often the easiest to cut. You can also rate every item from a receipt\u2019s Details.',
      h('div', { class: 'worth-sum' },
        h('div', { class: 'worth-col down' }, h('small', { text: 'Regret' }), h('b', { class: 'mono', text: money(sum(regret, 'price')) }), h('small', { text: plural(regret.length, 'item') })),
        h('div', { class: 'worth-col up' }, h('small', { text: 'Worth it' }), h('b', { class: 'mono', text: money(sum(worth, 'price')) }), h('small', { text: plural(worth.length, 'item') }))),
      next ? h('div', { class: 'worth-ask' },
        h('p', { class: 'worth-q' }, h('b', { text: next.item }), h('span', { class: 'note', text: `${money(next.price)} · ${next.store || 'No store'}, ${fmtDate(next.date)}` })),
        h('div', { class: 'feel-btns' },
          h('button', { type: 'button', class: 'feel up', onclick: () => rate(1) }, icon('heart'), 'Worth it'),
          h('button', { type: 'button', class: 'feel down', onclick: () => rate(-1) }, icon('thumbdown'), 'Regret'),
          h('button', { type: 'button', class: 'feel skip', onclick: () => { feelSkipped.add(next.id); render(); } }, 'Skip')),
        h('p', { class: 'fine left', text: `${plural(queue.length, 'purchase')} to rate. Groceries and bills are left out.` }))
        : h('p', { class: 'note', text: 'You\u2019ve rated everything. New purchases show up here.' }),
      regret.length ? h('div', { class: 'regret-list' }, h('p', { class: 'step-label', text: `Regrets, ${fmtMonth(month)}` }),
        regret.sort((a, b) => b.price - a.price).slice(0, 5).map((x) => h('div', { class: 'regret-row' }, h('span', { text: x.item }), h('span', { class: 'mono', text: money(x.price) })))) : null);
  }

  // ---------- MONTH AND YEAR IN REVIEW ----------
  const prevMonthKey = (k) => iso(new Date(+k.slice(0, 4), +k.slice(5, 7) - 2, 1)).slice(0, 7);
  function reviewStats(kind, key) {
    const inP = (d) => (kind === 'year' ? d.slice(0, 4) === key : d.slice(0, 7) === key);
    const prevKey = kind === 'year' ? String(+key - 1) : prevMonthKey(key);
    const inPrev = (d) => (kind === 'year' ? d.slice(0, 4) === prevKey : d.slice(0, 7) === prevKey);
    const ps = purchases.filter((p) => inP(p.date)), ts = taxes.filter((t) => inP(t.date));
    const slips = buildSlips(ps, ts).filter((x) => !(x.items.length && x.items.every(isSubCharge)));
    const total = r2(sum(ps, 'price') + sum(ts, 'tax'));
    const prevTotal = r2(sum(purchases.filter((p) => inPrev(p.date)), 'price') + sum(taxes.filter((t) => inPrev(t.date)), 'tax'));
    const from = kind === 'year' ? key + '-01-01' : key + '-01', to = kind === 'year' ? key + '-12-31' : `${key}-${String(daysIn(key)).padStart(2, '0')}`;
    const today = iso(new Date()), end = to < today ? to : today;
    // a day's average counts from your first receipt in the period, so starting in the fall doesn't water it down
    const firstIn = ps.map((p) => p.date).concat(ts.map((t) => t.date)).sort()[0];
    const start = firstIn && firstIn > from ? firstIn : from;
    const days = Math.max(1, Math.round((parseIso(end) - parseIso(start)) / 864e5) + 1);
    const cats = [...groupBy(ps.filter((p) => p.price > 0), 'category')].map(([c, rows]) => ({ name: catInfo(c).name, c: catInfo(c).c, t: sum(rows, 'price') })).sort((a, b) => b.t - a.t);
    const catSum = cats.reduce((a, x) => a + x.t, 0);
    const storeMap = new Map();
    for (const x of slips) { if (x.items.every((i) => catInfo(i.category).name === 'Bills')) continue; const k = x.store || 'No store', v = storeMap.get(k) || { name: k, visits: 0, t: 0 }; v.visits++; v.t = r2(v.t + sum(x.items, 'price') + sum(x.taxes, 'tax')); storeMap.set(k, v); }
    const stores = [...storeMap.values()].sort((a, b) => b.visits - a.visits || b.t - a.t);
    const itemMap = new Map();
    for (const p of ps) { if (isSubCharge(p) || p.price <= 0) continue; const k = itemKey(p.item); if (!k) continue; const v = itemMap.get(k) || { name: itemName(p.item), n: 0, t: 0 }; v.n += itemQty(p.item); v.t = r2(v.t + p.price); itemMap.set(k, v); }
    const topItem = [...itemMap.values()].sort((a, b) => b.n - a.n || b.t - a.t)[0];
    const biggest = slips.map((x) => ({ x, t: r2(sum(x.items, 'price') + sum(x.taxes, 'tax')) })).sort((a, b) => b.t - a.t)[0];
    const people = scopeId() ? [] : profiles.map((pr) => ({ p: pr, t: r2(sum(ps.filter((x) => x.profile_id === pr.id), 'price') + sum(ts.filter((x) => x.profile_id === pr.id), 'tax')) })).filter((x) => x.t > 0).sort((a, b) => b.t - a.t);
    const months = kind === 'year' ? MONTHS.map((m, i) => { const k = `${key}-${String(i + 1).padStart(2, '0')}`; return { name: m, k, t: r2(sum(ps.filter((p) => p.date.slice(0, 7) === k), 'price') + sum(ts.filter((t) => t.date.slice(0, 7) === k), 'tax')) }; }) : [];
    const dow = [0, 0, 0, 0, 0, 0, 0];
    for (const p of ps) if (!isSubCharge(p) && p.price > 0) dow[parseIso(p.date).getDay()] += p.price;
    const regret = ps.filter((p) => p.feel === -1), worth = ps.filter((p) => p.feel === 1);
    return { kind, key, label: kind === 'year' ? key : fmtMonth(key), prevLabel: kind === 'year' ? prevKey : MONTHS[+prevKey.slice(5, 7) - 1], total, prevTotal, days, perDay: total / days,
      receipts: slips.length, stores, cats, catSum, topItem, biggest, people, months, dow, ns: noSpend(from, end), regret: sum(regret, 'price'), worth: sum(worth, 'price'), rated: regret.length + worth.length, badges: badgeList() };
  }
  function reviewSlides(r) {
    const out = [];
    const slide = (color, kicker, big, sub, extra) => ({ color, kicker, big, sub, extra });
    const change = r.prevTotal > 0 ? (r.total - r.prevTotal) / r.prevTotal : null;
    out.push(slide('gold', r.kind === 'year' ? 'Your year in receipts' : 'Your month in receipts', r.label, `${plural(r.receipts, 'receipt')} from ${plural(r.stores.length, 'store')}. Here\u2019s how it went.`));
    out.push(slide('ink', 'You spent', money(r.total), `About ${money(r.perDay)} a day${change == null ? '.' : `, ${Math.abs(Math.round(change * 100))}% ${change > 0 ? 'more' : 'less'} than ${r.prevLabel}.`}`));
    if (r.cats.length) out.push(slide('green', 'Most of it went to', r.cats[0].name, `${money(r.cats[0].t)}, ${pct(r.cats[0].t, r.catSum)}% of everything before tax.`,
      h('div', { class: 'st-bars' }, r.cats.slice(0, 4).map((x) => h('div', { class: 'st-bar' }, h('span', { text: x.name }), h('i', { style: { width: Math.max(6, (x.t / r.cats[0].t) * 100) + '%' } }), h('b', { class: 'mono', text: moneyWhole(x.t) }))))));
    if (r.stores.length) out.push(slide('teal', r.stores[0].visits > 1 ? 'Your regular' : 'Where you shopped', r.stores[0].name, r.stores[0].visits > 1 ? `${plural(r.stores[0].visits, 'visit')}, ${money(r.stores[0].t)} in all.` : `${money(r.stores[0].t)}.`,
      r.stores.length > 1 ? h('ol', { class: 'st-list' }, r.stores.slice(1, 4).map((x) => h('li', null, h('span', { text: x.name }), h('b', { text: plural(x.visits, 'visit') })))) : null));
    if (r.topItem && r.topItem.n > 1) out.push(slide('pink', 'You couldn\u2019t get enough of', r.topItem.name, `${r.topItem.n} times, ${money(r.topItem.t)} in all.`));
    if (r.biggest) out.push(slide('orange', 'Biggest receipt', money(r.biggest.t), `${r.biggest.x.store || 'No store'}, ${fmtLong(r.biggest.x.date)}.`));
    if (r.people.length > 1) out.push(slide('blue', 'Who spent what', r.people[0].p.name, `spent the most: ${money(r.people[0].t)}.`,
      h('div', { class: 'st-bars' }, r.people.map((x) => h('div', { class: 'st-bar', c: colorVar(x.p.color) }, h('span', { text: x.p.name }), h('i', { style: { width: Math.max(6, (x.t / r.people[0].t) * 100) + '%' } }), h('b', { class: 'mono', text: moneyWhole(x.t) }))))));
    if (r.kind === 'year') {
      const startK = (firstReceiptDay() || '9999').slice(0, 7), nowK = thisMonth();
      const live = r.months.filter((m) => m.t > 0 && m.k > startK && m.k < nowK);
      if (live.length > 1) {
        const lo = live.slice().sort((a, b) => a.t - b.t)[0], hi = live.slice().sort((a, b) => b.t - a.t)[0], max = hi.t;
        out.push(slide('violet', 'Your lightest month', lo.name, `${money(lo.t)}. ${hi.name} was the biggest at ${money(hi.t)}.`,
          h('div', { class: 'st-months', 'aria-hidden': 'true' }, r.months.map((m) => h('span', { class: m === lo ? 'lo' : m === hi ? 'hi' : '' }, h('i', { style: { height: Math.max(3, (m.t / max) * 100) + '%' } }), h('small', { text: m.name[0] }))))));
      }
    } else {
      const d = r.dow.indexOf(Math.max(...r.dow));
      if (r.dow[d] > 0) out.push(slide('violet', 'Your big spending day', ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][d], `${money(r.dow[d])} of the month went out on ${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][d]}.`));
    }
    if (r.ns && r.ns.days > 0) out.push(slide('green', 'Quiet days', plural(r.ns.free, 'no-spend day'), r.ns.best > 1 ? `Your longest run was ${r.ns.best} days in a row.` : 'Bills and subscriptions don\u2019t count.'));
    if (r.rated >= 3) out.push(slide('violet', 'Worth it?', r.regret > 0 ? money(r.regret) : 'No regrets', r.regret > 0 ? `of things you regret buying, next to ${money(r.worth)} that was worth it.` : `Everything you rated, ${money(r.worth)}, was worth it.`));
    const got = r.badges.filter((b) => b.earned);
    if (got.length) out.push(slide('gold', 'Badges', `${got.length} of ${r.badges.length}`, got.length === r.badges.length ? 'Every single one.' : 'Keep going for the rest.',
      h('div', { class: 'st-badges' }, got.slice(0, 8).map(medal))));
    out.push({ summary: true, color: 'paper' });
    return out;
  }
  let story = null;
  const reviewInk = (r) => (r.kind === 'month' ? inkFor(r.key) : [165, 62]);
  const STORY_INK = { gold: [85, 20], ink: [258, 58], green: [165, 62], teal: [205, 42], pink: [355, 80], orange: [46, 95], blue: [268, 40], violet: [305, 75] };
  function openReview(kind, key) {
    const r = scoped(() => reviewStats(kind, key));
    if (!r.receipts) { toast(`No receipts in ${r.label} yet.`); return; }
    story = { r, slides: reviewSlides(r), i: 0, paused: false, timer: 0 };
    closeSheets();
    $('story').hidden = false;
    document.documentElement.classList.add('story-open');
    for (const el of [$('app'), document.querySelector('.top'), $('side'), $('open-add')]) if (el) el.inert = true;
    $('story-label').textContent = (kind === 'year' ? `${key} in review` : `${fmtMonth(key)} in review`) + (scopeId() ? ` · ${profileById(scopeId()).name}` : '');
    $('story-bars').replaceChildren(...story.slides.map(() => h('span', null, h('i'))));
    drawStory();
    $('story-close').focus({ preventScroll: true });
  }
  function closeStory() {
    if (!story) return;
    clearTimeout(story.timer); if (story.url) URL.revokeObjectURL(story.url); story = null;
    $('story').hidden = true;
    document.documentElement.classList.remove('story-open');
    for (const el of [$('app'), document.querySelector('.top'), $('side'), $('open-add')]) if (el) el.inert = false;
    maybeAskReview();
  }
  function storyGo(d) {
    if (!story) return;
    const i = story.i + d;
    if (i < 0) return;
    if (i >= story.slides.length) { closeStory(); return; }
    story.i = i; haptic('tick'); drawStory();
  }
  function drawStory() {
    const { slides, i, r } = story, sl = slides[i];
    clearTimeout(story.timer);
    [...$('story-bars').children].forEach((b, k) => { b.className = k < i ? 'done' : k === i ? 'now' : ''; });
    const stage = $('story-stage');
    const card = $('story').querySelector('.story-card');
    wear(card, STORY_INK[sl.color] || reviewInk(r));
    if (!story.seal) { story.seal = Engrave.create(); const cv = card.querySelector('canvas'); story.seal.attach(cv); }
    const mix = (n) => r.cats.slice(0, 6).map((x, k) => 1 + ((k * 3 + n * 5) % 7) / 3);
    setTimeout(() => { if (story && story.seal.cv.isConnected) { story.seal.measure(); story.seal.set({ values: mix(i), counts: [i + 1, i * 2, 3, i, 5, 2], days: new Array(24 + i).fill(1) }, i ? 'morph' : 'draw'); } }, 30);
    if (sl.summary) {
      // the last screen is the picture itself: what you see is exactly what gets shared
      const img = h('img', { alt: `${r.label} in review: ${r.hide ? 'amounts hidden' : money(r.total) + ' spent'}, ${plural(r.receipts, 'receipt')}`, width: 1080, height: 1350 });
      const paintNote = async () => { const blob = await reviewImage(r); if (!img.isConnected || !blob) return; if (story && story.url) URL.revokeObjectURL(story.url); const u = URL.createObjectURL(blob); if (story) story.url = u; img.src = u; };
      const hide = h('button', { class: 'text-btn center', type: 'button', text: r.hide ? 'Show the amounts' : 'Hide the amounts', onclick: () => { r.hide = !r.hide; hide.textContent = r.hide ? 'Show the amounts' : 'Hide the amounts'; paintNote(); } });
      stage.replaceChildren(h('div', { class: 'st-slide st-summary' },
        h('div', { class: 'st-note' }, img),
        h('div', { class: 'st-actions' },
          h('button', { class: 'btn primary', type: 'button', onclick: () => shareReview(r) }, icon('share'), 'Share'),
          h('button', { class: 'btn ghost', type: 'button', onclick: closeStory }, 'Done')), hide));
      requestAnimationFrame(paintNote);
    } else {
      stage.replaceChildren(h('div', { class: 'st-slide' + (reduceMotion ? '' : ' in') },
        h('p', { class: 'st-kicker', text: sl.kicker }),
        h('p', { class: 'st-big' + (String(sl.big).length > 14 ? ' long' : ''), text: sl.big }),
        h('p', { class: 'st-sub', text: sl.sub }),
        sl.extra || null));
    }
    $('story').classList.toggle('last', !!sl.summary);
    if (!reduceMotion && !sl.summary && !story.paused) story.timer = setTimeout(() => storyGo(1), 6500);
  }
  $('story-next').addEventListener('click', () => storyGo(1));
  $('story-prev').addEventListener('click', () => storyGo(-1));
  $('story-close').addEventListener('click', closeStory);
  // hold to pause, like other story viewers
  $('story-stage').addEventListener('pointerdown', () => { if (story) { story.paused = true; clearTimeout(story.timer); $('story').classList.add('paused'); } });
  window.addEventListener('pointerup', () => { if (story && story.paused) { story.paused = false; $('story').classList.remove('paused'); drawStory(); } });
  document.addEventListener('keydown', (e) => {
    if (!story) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'ArrowRight') { stop(); storyGo(1); } else if (e.key === 'ArrowLeft') { stop(); storyGo(-1); } else if (e.key === 'Escape') { stop(); closeStory(); }
  }, true);
  // the picture to share: the period's seal, printed like a note. Amounts can be left off.
  async function reviewImage(r) {
    const W = 1080, H = 1350, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), [hue] = reviewInk(r), who = wear(h('div', { class: 'night', hidden: true }), reviewInk(r));
    document.body.append(who); const inks = Engrave.inksOf(who); who.remove();
    try { await Promise.all(['500 150px Imbue', '500 30px "Public Sans"'].map((f) => document.fonts.load(f))); } catch {}
    const ink = `oklch(.97 .015 ${hue})`, soft = `oklch(.82 .045 ${hue})`;
    g.fillStyle = `oklch(.27 .06 ${hue})`; g.fillRect(0, 0, W, H);
    // the seal
    const S = 860, sc = document.createElement('canvas');
    const ps = purchases.filter((p) => p.date.startsWith(r.key)), ts = taxes.filter((t) => t.date.startsWith(r.key));
    const data = r.kind === 'month' ? sealData(r.key, ps, ts, sealRows(byCategory(ps))) : { values: r.cats.slice(0, 6).map((x) => x.t), counts: r.cats.slice(0, 6).map((x, i) => i * 3 + 2), days: r.months.map((m) => m.t), upTo: r.key === String(new Date().getFullYear()) ? new Date().getMonth() + 1 : 12 };
    Engrave.stamp(sc, data, { size: S, inks });
    g.drawImage(sc, (W - S) / 2, 170, S, S);
    const text = (t, x, y, font, color, align = 'left', max) => { g.font = font; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic'; if (max) while (g.measureText(t).width > max && t.length > 4) t = t.slice(0, -2).trimEnd() + '…'; g.fillText(t, x, y); };
    text('Tilly', 70, 118, '500 76px Imbue', ink);
    text(r.kind === 'year' ? `${r.label} in review` : r.label, W - 70, 112, '500 34px "Public Sans"', soft, 'right');
    const big = r.hide ? r.label.replace(/ \d{4}$/, '') : moneyWhole(r.total);
    text(r.hide ? (r.kind === 'year' ? 'A year in receipts' : 'A month in receipts') : 'Spent', W / 2, 505, '400 34px "Public Sans"', soft, 'center');
    text(big, W / 2, 652, `500 ${big.length > 8 ? 124 : big.length > 6 ? 150 : 176}px Imbue`, ink, 'center');
    text(plural(r.receipts, 'receipt'), W / 2, 716, '400 34px "Public Sans"', soft, 'center');
    const facts = [r.cats[0] && ['Most of it went to', r.cats[0].name], r.stores[0] && ['Favorite store', r.stores[0].name], r.ns && ['No-spend days', String(r.ns.free)], ['Badges', `${r.badges.filter((b) => b.earned).length} of ${r.badges.length}`]].filter(Boolean).slice(0, 4);
    facts.forEach(([a, b], i) => { const x = i % 2 ? W / 2 + 25 : 70, y = 1125 + (i > 1 ? 130 : 0); text(a, x, y, '400 28px "Public Sans"', soft); text(b, x, y + 58, '500 62px Imbue', ink, 'left', W / 2 - 95); });
    return new Promise((res) => c.toBlob(res, 'image/png'));
  }
  async function shareReview(r) {
    const text = `My ${r.label} in receipts: ${r.hide ? '' : money(r.total) + ' across '}${plural(r.receipts, 'receipt')}${r.cats[0] ? `, mostly ${r.cats[0].name.toLowerCase()}` : ''}. Made with Tilly.`;
    try {
      const blob = await reviewImage(r);
      const file = new File([blob], `tilly-${r.key}-review.png`, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
      if (NATIVE && Share) { await Share.share({ title: `${r.label} in review`, text }); return; }
      const url = URL.createObjectURL(blob), a = h('a', { href: url, download: file.name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
      toast('Picture downloaded');
    } catch (e) { if (!/abort|cancel/i.test(String(e && (e.name || e.message)))) toast("Couldn't share right now."); }
  }
  function lookBackCard() {
    const y = month === 'all' ? iso(new Date()).slice(0, 4) : month.slice(0, 4);
    const mk = month === 'all' ? prevMonthKey(thisMonth()) : month;
    return cardI('Look back', 'A short story of your spending, one screen at a time, with a picture to share at the end.',
      h('div', { class: 'look-back' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => openReview('year', y) }, icon('spark'), `${y} in review`),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => openReview('month', mk) }, `${MONTHS[+mk.slice(5, 7) - 1]} in review`)));
  }

  // ---------- HEADS UP: returns closing, warranties ending, scans to check ----------
  function homeAlerts() {
    const rows = [];
    for (const x of buildSlips(purchases, taxes).filter((y) => y.meta)) {
      const m = x.meta, at = `${x.store || 'Receipt'}, ${fmtDate(x.date)}`, go = () => openReceipt(x);
      if (m.needs_check) rows.push({ n: -1, icon: 'alert', title: 'A scan to check', sub: at, c: 'var(--warn)', go });
      if (m.return_by && daysLeft(m.return_by) >= 0 && daysLeft(m.return_by) <= 7) rows.push({ n: daysLeft(m.return_by), icon: 'calendar', title: `Return window: ${leftText(m.return_by)}`, sub: at, c: 'var(--warn)', go });
      if (m.warranty_until && daysLeft(m.warranty_until) >= 0 && daysLeft(m.warranty_until) <= 30) rows.push({ n: daysLeft(m.warranty_until), icon: 'shield', title: `Warranty: ${leftText(m.warranty_until)}`, sub: at, go });
    }
    rows.sort((a, b) => a.n - b.n);
    if (rows.length > 3) return [...rows.slice(0, 2), { icon: 'calendar', title: `${rows.length - 2} more to look at`, sub: 'Scans, returns and warranties', go: () => setTab(rows.slice(2).every((r) => r.n < 0) ? 'receipts' : 'returns') }];
    return rows;
  }

  // ---------- REMINDERS: subscriptions about to renew, returns closing, warranties ending (phone apps) ----------
  const ALERT_IDS = 'tilly-alert-ids';
  const alertPrefs = () => ({ renew: Number(ls.get('tilly-renew-days') || 0), returns: ls.get('tilly-return-alerts') !== 'off' });
  async function askAlertsPermission() {
    if (!Notes || !alertPrefs().returns) return;
    try { const st = await Notes.checkPermissions(); if (st.display !== 'granted') await Notes.requestPermissions(); } catch {}
    scheduleAlerts();
  }
  let alertsT = 0;
  function scheduleAlerts() { clearTimeout(alertsT); alertsT = setTimeout(scheduleAlertsNow, 800); }
  async function scheduleAlertsNow() {
    if (!Notes || mode !== 'remote' || !loaded) return;
    try {
      const old = JSON.parse(ls.get(ALERT_IDS) || '[]');
      if (old.length) await Notes.cancel({ notifications: old.map((id) => ({ id })) }).catch(() => {});
      ls.set(ALERT_IDS, '[]');
      const st = await Notes.checkPermissions().catch(() => ({ display: 'denied' }));
      if (st.display !== 'granted') return;
      const prefs = alertPrefs(), now = Date.now(), list = [];
      const at = (d) => { const x = parseIso(d); x.setHours(9, 0, 0, 0); return x; };
      const add = (id, d, title, body) => { const when = at(d); if (when.getTime() > now + 60e3 && when.getTime() < now + 400 * 864e5) list.push({ id: 7000 + (parseInt(stableId(id).replace(/-/g, '').slice(0, 7), 16) % 900000), title, body, schedule: { at: when, allowWhileIdle: true } }); };
      if (prefs.returns) for (const x of buildSlips(purchases, taxes)) {
        const m = x.meta; if (!m) continue;
        if (m.return_by) {
          add('ret3|' + x.receipt, addDays(m.return_by, -3), `Return window closes in 3 days`, `${x.store || 'A receipt'} from ${fmtDate(x.date)}: the last day to return is ${fmtFull(m.return_by)}.`);
          add('ret1|' + x.receipt, addDays(m.return_by, -1), 'Last day to return is tomorrow', `${x.store || 'A receipt'} from ${fmtDate(x.date)}.`);
        }
        if (m.warranty_until) {
          add('war30|' + x.receipt, addDays(m.warranty_until, -30), 'A warranty ends in a month', `${x.store || 'A receipt'} from ${fmtFull(x.date)}: covered until ${fmtFull(m.warranty_until)}.`);
          add('war7|' + x.receipt, addDays(m.warranty_until, -7), 'A warranty ends in a week', `${x.store || 'A receipt'} from ${fmtFull(x.date)}: covered until ${fmtFull(m.warranty_until)}.`);
        }
      }
      if (prefs.renew) for (const sub of subscriptions.filter((x) => x.active)) {
        const next = nextRenewal(sub); if (!next) continue;
        add('sub|' + sub.id + '|' + next, addDays(next, -prefs.renew), `${sub.name} renews ${prefs.renew === 1 ? 'tomorrow' : `in ${prefs.renew} days`}`, `${money(sub.amount)} on ${fmtFull(next)}. Cancel before then if you don't need it.`);
      }
      list.sort((a, b) => a.schedule.at - b.schedule.at);
      const keep = list.slice(0, 48); // phones only hold so many scheduled notifications
      if (keep.length) await Notes.schedule({ notifications: keep });
      ls.set(ALERT_IDS, JSON.stringify(keep.map((x) => x.id)));
    } catch (e) { console.error('alerts', e); }
  }
  // a subscription's next renewal on or after today
  function nextRenewal(sub) {
    if (!sub.start_date) return null;
    const today = iso(new Date());
    let d = sub.start_date, guard = 0;
    while (d < today && guard++ < 1000) d = sub.cadence === 'weekly' ? addDays(d, 7) : sub.cadence === 'yearly' ? addYears(d, 1) : (() => { const x = parseIso(sub.start_date), n = parseIso(d); const t = new Date(n.getFullYear(), n.getMonth() + 1, 1); t.setDate(Math.min(x.getDate(), new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate())); return iso(t); })();
    return d;
  }

  // ---------- small touches: haptics, asking for a store rating ----------
  const HapticsP = plugin('Haptics');
  function haptic(kind) {
    if (!HapticsP) return;
    try {
      if (kind === 'success') HapticsP.notification({ type: 'SUCCESS' });
      else if (kind === 'tick') HapticsP.selectionChanged ? HapticsP.selectionStart().then(() => HapticsP.selectionChanged()).then(() => HapticsP.selectionEnd()).catch(() => {}) : null;
      else HapticsP.impact({ style: 'LIGHT' });
    } catch {}
  }
  // The App Store and Google Play show their own rating popup, and decide themselves how often.
  // Tilly asks at good moments only: after a saved receipt or a finished review, once it's been used a while.
  const ReviewP = STORE === 'appstore' || STORE === 'play' ? plugin('InAppReview') : null;
  function maybeAskReview() {
    if (!ReviewP || mode !== 'remote' || !loaded) return;
    const k = 'tilly-rate-' + userId(), first = Number(ls.get('tilly-first-use') || Date.now()), last = Number(ls.get(k) || 0);
    if (!ls.get('tilly-first-use')) ls.set('tilly-first-use', String(first));
    const n = buildSlips(purchases, taxes).filter((x) => !(x.items.length && x.items.every(isSubCharge))).length;
    if (n < 8 || Date.now() - first < 3 * 864e5 || Date.now() - last < 120 * 864e5) return;
    ls.set(k, String(Date.now()));
    setTimeout(() => { ReviewP.requestReview().catch(() => {}); }, 1600);
  }
  // Rate Tilly in Help opens the store page: Apple and Google both say not to call their popup from a button,
  // since they may quietly show nothing. Put the number from Tilly's App Store link here once it's listed.
  const APP_STORE_ID = '';
  const RATE_URL = STORE === 'play' ? 'https://play.google.com/store/apps/details?id=io.github.tanishqisawesome.tilly'
    : STORE === 'appstore' && APP_STORE_ID ? `https://apps.apple.com/app/id${APP_STORE_ID}?action=write-review` : null;
  function openRatePage() {
    if (!RATE_URL) return;
    if (Browser) Browser.open({ url: RATE_URL }).catch(() => window.open(RATE_URL, '_blank', 'noopener'));
    else window.open(RATE_URL, '_blank', 'noopener');
  }
  function afterReceiptSaved() { setTimeout(checkBadges, 900); }

  // ---------- APP LOCK: Face ID, Touch ID or fingerprint (phone apps) ----------
  const BioP = NATIVE ? plugin('NativeBiometric') : null;
  const lockKey = () => 'tilly-lock-' + userId();
  let bio = null, lockHiddenAt = 0;
  async function bioCheck() {
    if (!BioP) return null;
    try { const r = await BioP.isAvailable({ useFallback: true }); bio = r && r.isAvailable ? r : null; } catch { bio = null; }
    return bio;
  }
  const bioName = () => (!bio ? 'Face ID or fingerprint' : bio.biometryType === 2 ? 'Face ID' : bio.biometryType === 1 ? 'Touch ID' : bio.biometryType === 4 ? 'Face unlock' : 'Fingerprint');
  const lockOn = () => mode === 'remote' && !!BioP && !!userId() && ls.get(lockKey()) === '1';
  function showLock(prompt) {
    if (!lockOn() || !$('lock').hidden) return;
    $('lock').hidden = false; $('lock-msg').textContent = '';
    paintLater($('lock-seal'), (cv) => Engrave.stamp(cv, { values: [5, 4, 3, 2], counts: [4, 1, 6, 2], days: new Array(24).fill(1) }, { how: prompt ? 'draw' : false }));
    document.documentElement.classList.add('locked');
    for (const el of [$('app'), $('auth'), document.querySelector('.top'), $('side'), $('open-add')]) if (el) el.inert = true;
    if (prompt) unlockNow();
  }
  function hideLock() {
    $('lock').hidden = true;
    document.documentElement.classList.remove('locked');
    for (const el of [$('app'), $('auth'), document.querySelector('.top'), $('side'), $('open-add')]) if (el) el.inert = false;
  }
  let unlocking = false;
  async function unlockNow() {
    if (unlocking) return; unlocking = true;
    try { await BioP.verifyIdentity({ reason: 'Unlock Tilly', title: 'Unlock Tilly', subtitle: '', description: '', useFallback: true, fallbackTitle: 'Use passcode' }); hideLock(); haptic('light'); }
    catch { $('lock-msg').textContent = 'Not unlocked. Tap Unlock to try again.'; }
    finally { unlocking = false; }
  }
  $('lock-go').addEventListener('click', unlockNow);
  $('stamp-see').addEventListener('click', () => { $('stamp').hidden = true; setTab('badges'); });
  $('lock-out').addEventListener('click', async () => { hideLock(); await signOut(); });
  // the app switcher shows the lock screen, not your spending; coming back within a minute needs no unlock
  document.addEventListener('visibilitychange', () => {
    if (!lockOn() || $('app').hidden) return;
    if (document.visibilityState === 'hidden') { lockHiddenAt = Date.now(); showLock(false); }
    else if (!$('lock').hidden) { if (Date.now() - lockHiddenAt < 60e3) hideLock(); else unlockNow(); }
  });
  async function setLock(on) {
    if (on) {
      if (!(await bioCheck())) { toast(`Set up ${bioName()} in your phone's settings first.`); return; }
      try { await BioP.verifyIdentity({ reason: 'Turn on the app lock', title: 'Turn on the app lock', useFallback: true }); }
      catch { toast('The lock stays off.'); return; }
      ls.set(lockKey(), '1'); toast(`Tilly now opens with ${bioName()}.`);
    } else { ls.del(lockKey()); toast('App lock is off.'); }
    render();
  }

  // ---------- THEME: dark, light or follow the phone ----------
  const themePref = () => ls.get('tilly-theme') || 'dark';
  const lightMq = window.matchMedia ? matchMedia('(prefers-color-scheme: light)') : null;
  // phone apps: the clock and battery icons switch too, or they'd be white on the light theme
  const BarsP = plugin('SystemBars');
  function applyTheme() {
    const t = themePref(), light = t === 'light' || (t === 'auto' && lightMq && lightMq.matches);
    const root = document.documentElement;
    if (light) root.setAttribute('data-theme', 'light'); else root.removeAttribute('data-theme');
    const cs = document.querySelector('meta[name="color-scheme"]'); if (cs) cs.setAttribute('content', light ? 'light' : 'dark');
    if (BarsP) Promise.resolve().then(() => BarsP.setStyle({ style: light ? 'LIGHT' : 'DARK' })).catch(() => {});
    Engrave.tint(); paintBar(); setTimeout(paintBar, 60);      // and once more, in case the page color is still changing
  }
  // the browser's own bar takes the page color, whatever this month's ink is
  function paintBar() {
    const meta = document.querySelector('meta[name="theme-color"]'); if (!meta || !document.body) return;
    const c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d'); g.fillStyle = getComputedStyle(document.body).backgroundColor; g.fillRect(0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    meta.setAttribute('content', '#' + [r, gg, b].map((x) => x.toString(16).padStart(2, '0')).join(''));
  }
  if (lightMq && lightMq.addEventListener) lightMq.addEventListener('change', () => { if (themePref() === 'auto') applyTheme(); });
  applyTheme();

  // ---------- shared view pieces ----------
  const avatar = (name, c, cls = '') => h('span', { class: 'avatar ' + cls, c, text: initial(name), 'aria-hidden': 'true' });
  const dot = (c) => h('i', { class: 'dot', c });
  function card(title, note, ...body) {
    return h('section', { class: 'card' }, title || note ? h('div', { class: 'card-head' }, h('div', null, title && h('h2', { text: title }), note && h('p', { class: 'note', text: note }))) : null, ...body);
  }
  // ---------- small "i" popups: the explanation is a tap away instead of taking up the page ----------
  let popEl = null, popFor = null;
  function closePop() {
    if (popEl) { popEl.remove(); popEl = null; }
    if (popFor) { popFor.setAttribute('aria-expanded', 'false'); popFor = null; }
  }
  function placePop() {
    if (!popEl || !popFor) return;
    const r = popFor.getBoundingClientRect();
    // the button scrolled away or left the page: the popup goes with it
    if (!popFor.isConnected || r.bottom < 0 || r.top > window.innerHeight || !r.width) { closePop(); return; }
    const w = Math.min(300, window.innerWidth - 24);
    const left = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), window.innerWidth - w - 12);
    popEl.style.width = w + 'px'; popEl.style.left = left + 'px';
    const ph = popEl.offsetHeight, below = r.bottom + 8;
    const up = below + ph > window.innerHeight - 12 && r.top - 8 - ph > 12;
    popEl.style.top = (up ? r.top - 8 - ph : below) + 'px';
    popEl.style.setProperty('--arrow', Math.round(r.left + r.width / 2 - left) + 'px');
    popEl.classList.toggle('above', up);
  }
  function infoBtn(text, label) {
    const b = h('button', { type: 'button', class: 'info-btn', 'aria-label': label || 'More about this', 'aria-expanded': 'false' }, icon('info'));
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (popFor === b) { closePop(); return; }
      closePop();
      popFor = b; b.setAttribute('aria-expanded', 'true');
      popEl = h('div', { class: 'pop', role: 'status' }, typeof text === 'function' ? text() : text);
      document.body.append(popEl);
      placePop();
    });
    return b;
  }
  document.addEventListener('click', (e) => { if (popEl && !popEl.contains(e.target)) closePop(); });
  window.addEventListener('scroll', placePop, { passive: true, capture: true });
  window.addEventListener('resize', placePop);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popEl) { e.stopImmediatePropagation(); const b = popFor; closePop(); if (b) b.focus(); } }, true);
  // a card whose explanation sits behind an "i" next to its title
  function cardI(title, info, ...body) {
    return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('div', null, h('h2', { class: 'with-info' }, title, info ? infoBtn(info, `About ${title}`) : null))), ...body);
  }
  // a bottom sheet for details (a tip's explanation and what to do about it)
  function openDetail(title, ...nodes) {
    $('detail-title').textContent = title;
    $('detail-body').replaceChildren(...nodes.flat().filter(Boolean));
    openSheet('sheet-detail');
  }
  function rmButton(onConfirm) {
    const b = h('button', { class: 'rm', text: 'Remove' });
    b.addEventListener('click', async () => {
      if (!b.classList.contains('armed')) {
        b.classList.add('armed'); b.textContent = 'Confirm';
        setTimeout(() => { if (b.isConnected && !b.disabled) { b.classList.remove('armed'); b.textContent = 'Remove'; } }, 4000);
        return;
      }
      b.disabled = true; b.textContent = '…';
      try { await onConfirm(); toast('Removed'); await refresh(); }
      catch { b.disabled = false; b.textContent = 'Remove'; b.classList.remove('armed'); toast("Couldn't remove it. Try again."); }
    });
    return b;
  }
  function catSelect(value, onChange) {
    const sel = h('select', { class: 'cat-select', 'aria-label': 'Category' }, CATS.map((c) => new Option(c.name, c.name)));
    sel.value = catInfo(value).name;
    if (onChange) sel.addEventListener('change', () => onChange(sel.value));
    return sel;
  }
  // One slip per receipt: rows that share a receipt id, even when its items are split between people.
  // Older rows without an id group by date, store and person; subscription charges by charge.
  const legacyKey = (x) => `${x.date}|${x.store || ''}|${x.profile_id}`;
  const rowRid = (x) => (x.receipt && !String(x.receipt).startsWith('sub:') ? String(x.receipt) : '');
  const rowKey = (x) => (rowRid(x) ? 'r:' + rowRid(x) : x.receipt ? `s:${x.receipt}|${x.date}` : 'k:' + legacyKey(x));
  function buildSlips(ps, ts) {
    const m = new Map(), firstByKey = new Map();
    const make = (k, x) => {
      const s = { key: k, receipt: rowRid(x) || null, date: x.date, store: x.store || '', profile_id: x.profile_id, items: [], taxes: [] };
      m.set(k, s); if (!firstByKey.has(legacyKey(x))) firstByKey.set(legacyKey(x), s);
      return s;
    };
    for (const p of ps) { const k = rowKey(p); (m.get(k) || make(k, p)).items.push(p); }
    for (const t of ts) {
      const k = rowKey(t);
      // a tax saved without a receipt id belongs with its items
      const s = m.get(k) || (!rowRid(t) && firstByKey.get(legacyKey(t))) || make(k, t);
      s.taxes.push(t);
    }
    for (const s of m.values()) {
      const spent = new Map();
      for (const x of s.items) spent.set(x.profile_id, (spent.get(x.profile_id) || 0) + x.price);
      for (const x of s.taxes) if (!spent.has(x.profile_id)) spent.set(x.profile_id, 0);
      s.people = [...spent.keys()].sort((a, b) => spent.get(b) - spent.get(a));
      if (s.people.length > 1) s.profile_id = s.people[0];
      s.meta = metaFor(s.receipt);
    }
    return [...m.values()].sort((a, b) => b.date.localeCompare(a.date) || a.store.localeCompare(b.store));
  }
  // the whole receipt, even when only one person's part of a split receipt is on screen
  function fullSlip(s) {
    if (!s.receipt) return s;
    return buildSlips(purchases.filter((p) => p.receipt === s.receipt), taxes.filter((t) => t.receipt === s.receipt))[0] || s;
  }
  // On the Receipts tab, receipts start folded to one line; tap one to see its items.
  const openSlips = new Set();
  const slipKey = (s) => s.key || `${s.date}|${s.store}|${s.profile_id}`;
  function slipEl(s, { compact = false, edit = false, fold = false } = {}) {
    const p = profileById(s.profile_id) || { name: '?', color: 'blue' };
    const it = sum(s.items, 'price'), tt = sum(s.taxes, 'tax'), c = colorVar(p.color);
    const key = slipKey(s), open = !fold || openSlips.has(key);
    const split = (s.people || []).length > 1 && s.people.every((id) => profileById(id));
    const whoEl = split
      ? h('span', { class: 'who who-split' }, h('span', { class: 'dots' }, s.people.map((id) => dot(pColor(id)))), 'Split: ' + listNames(s.people.map((id) => profileById(id).name)))
      : h('span', { class: 'who', c }, dot(c), p.name);
    const headKids = [
      h('span', { class: 'slip-store', text: s.store || 'No store' }),
      h('span', { class: 'slip-total', text: money(r2(it + tt)) }),
      h('span', { class: 'slip-meta' }, whoEl, h('span', { text: (fold ? '' : fmtLong(s.date) + (compact ? ' · ' : '')) + (compact || fold ? plural(s.items.length, 'item') : '') }), ...slipPills(s))];
    const head = fold
      ? h('button', { type: 'button', class: 'slip-head', 'aria-expanded': String(open) }, ...headKids, h('span', { class: 'slip-chev', 'aria-hidden': 'true' }, icon('chev')))
      : h('div', { class: 'slip-head' }, ...headKids);
    const slip = h('article', { class: 'slip' + (compact ? ' compact' : '') + (fold ? ' fold' : '') + (fold && !open ? ' shut' : '') }, head);
    if (compact) return slip;
    const lines = h('div', { class: 'slip-lines' });
    for (const x of s.items.slice().sort((a, b) => String(a.item).localeCompare(String(b.item)))) {
      const nm = h('span', { class: 'nm' }, h('span', { class: 'nm-top' }, split ? dot(pColor(x.profile_id)) : null, h('span', { text: x.item }),
        x.feel ? h('span', { class: 'feel-mark ' + (x.feel > 0 ? 'up' : 'down'), title: x.feel > 0 ? 'Worth it' : 'Regret', 'aria-label': x.feel > 0 ? 'Worth it' : 'Regret' }, icon(x.feel > 0 ? 'heart' : 'thumbdown')) : null));
      nm.append(edit
        ? catSelect(x.category, async (v) => { try { await db().setCategory(x.id, v); toast(`Moved to ${v}`); await refresh(); } catch { toast("Couldn't change the category."); } })
        : h('span', { class: 'tag', c: catInfo(x.category).c, text: catInfo(x.category).name }));
      lines.append(h('div', { class: 'slip-line' }, nm, h('span', { class: 'p' + (x.price < 0 ? ' neg' : ''), text: money(x.price) }), edit ? rmButton(() => db().deletePurchase(x.id)) : h('span')));
    }
    // a split receipt has one tax line per person, marked like their items
    const taxRows = split ? s.taxes.slice().sort((a, b) => s.people.indexOf(a.profile_id) - s.people.indexOf(b.profile_id)) : s.taxes;
    for (const t of taxRows) {
      const who = split ? profileById(t.profile_id) : null;
      const label = who ? h('span', { class: 'nm-top' }, dot(pColor(t.profile_id)), h('span', { text: `${who.name}'s tax` })) : h('span', { text: 'Tax' });
      lines.append(h('div', { class: 'slip-line tax' }, label, h('span', { class: 'p', text: money(t.tax) }), edit ? rmButton(() => db().deleteTax(t.id)) : h('span')));
    }
    if (!s.partial) lines.append(h('div', { class: 'slip-line sum' + (s.taxes.length ? '' : ' tax') }, h('span', { text: 'Total' }), h('span', { class: 'p', text: money(r2(it + tt)) }), h('span')));
    if (edit && !s.partial) {
      const subOnly = s.items.length > 0 && s.items.every(isSubCharge);
      lines.append(h('div', { class: 'slip-actions' },
        subOnly ? h('span', { class: 'note', text: 'Added by a subscription' }) : h('button', { class: 'btn ghost small', onclick: () => openAdd(s) }, icon('edit'), 'Edit receipt'),
        armButton('danger-link', 'Delete receipt', 'Tap again to delete it', async () => { await db().deleteReceipt(s); toast('Receipt deleted'); await refresh(); })));
    }
    if (!edit && !s.partial && !(s.items.length && s.items.every(isSubCharge))) {
      const m = s.meta;
      lines.append(h('div', { class: 'slip-foot' },
        m && m.note ? h('p', { class: 'slip-note', text: m.note }) : null,
        m && m.tags && m.tags.length ? h('div', { class: 'tag-row' }, m.tags.map((t) => h('span', { class: 'rtag', text: t }))) : null,
        h('button', { type: 'button', class: 'btn ghost small slip-details', onclick: () => openReceipt(s) }, icon('dots'), 'Details')));
    }
    slip.append(lines);
    if (fold) {
      lines.hidden = !open;
      head.addEventListener('click', () => {
        const opening = lines.hidden;
        lines.hidden = !opening; slip.classList.toggle('shut', !opening);
        lines.classList.toggle('unroll', opening); if (opening) haptic('light');
        head.setAttribute('aria-expanded', String(opening));
        if (opening) openSlips.add(key); else openSlips.delete(key);
      });
    }
    return slip;
  }
  function animateNumber(el, to) {
    const from = heroShown; heroShown = to;
    if (reduceMotion || from == null || from === to) { el.textContent = money(to); return; }
    const t0 = performance.now(), dur = 500;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = money(from + (to - from) * e); if (k < 1 && el.isConnected) requestAnimationFrame(step); else el.textContent = money(to); };
    requestAnimationFrame(step);
  }

  // Share on Home opens a QR code holding a plain-text summary of the month.
  function monthSummary(key, ps, ts) {
    const m = (v) => money(v, '-');
    const items = sum(ps, 'price'), tax = sum(ts, 'tax');
    const rows = profiles.map((p) => ({ n: p.name, t: sum(ps.filter((x) => x.profile_id === p.id), 'price') })).filter((x) => x.t !== 0).sort((a, b) => b.t - a.t);
    return [`Tilly - ${fmtMonth(key)}`, ...rows.map((r) => `${r.n}: ${m(r.t)}`), `Tax: ${m(tax)}`, `Total: ${m(r2(items + tax))}`, `${plural(ps.length, 'item')}`].join('\n');
  }
  let qrSummary = '';
  function openQr(key, ps, ts) {
    qrSummary = monthSummary(key, ps, ts);
    $('qr-title').textContent = key === 'all' ? 'Share all-time totals' : `Share ${fmtMonth(key)}`;
    $('qr-text').textContent = qrSummary;
    const box = $('qr-box'); box.textContent = '';
    if (window.qrcode) {
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
      const qr = qrcode(0, 'M'); qr.addData(qrSummary, 'Byte'); qr.make();
      const n = qr.getModuleCount(), q = 2, size = n + q * 2;
      let d = '';
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + q} ${y + q}h1v1h-1z`;
      box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code of the summary"><path fill="#14161f" d="${d}"/></svg>`;
    }
    $('qr-share').hidden = !navigator.share;
    openSheet('sheet-qr');
  }
  $('qr-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(qrSummary); toast('Summary copied'); } catch (e) { toast("Couldn't copy. Select the text instead."); }
  });
  $('qr-share').addEventListener('click', async () => { try { await navigator.share({ title: 'Tilly', text: qrSummary }); } catch (e) {} });

  // ---------- HOME ----------
  // One seal, drawn from the month: a ring for each category (or person), a petal for each day.
  const homeSeal = Engrave.create();
  let sealShown = null, homeBy = 'cat', homeFocus = null;
  const inkVar = (i) => `var(--i${Math.min(i, Engrave.SLOTS - 1)})`;
  // the biggest four, and everything else in the last ring: fewer rings draw better and read faster
  const RINGS = 5;
  function sealRows(rows) {
    if (rows.length <= RINGS) return rows;
    const top = rows.slice(0, RINGS - 1), rest = rows.slice(RINGS - 1);
    return [...top, { name: `${rest.length} more`, t: r2(rest.reduce((a, x) => a + x.t, 0)), n: rest.reduce((a, x) => a + x.n, 0), more: rest }];
  }
  const byCategory = (ps) => CATS.map((c) => { const its = ps.filter((p) => catInfo(p.category).name === c.name); return { name: c.name, t: sum(its, 'price'), n: its.length, cat: c }; }).filter((x) => x.t > 0).sort((a, b) => b.t - a.t);
  // what a stretch of time looks like as a seal
  function sealData(key, ps, ts, rows) {
    const all = ps.concat(ts.map((t) => ({ date: t.date, price: t.tax }))), today = iso(new Date());
    let days = [], upTo = Infinity;
    if (key === 'all') {
      const ks = [...new Set(all.map((x) => x.date.slice(0, 7)))].sort().slice(-24);
      days = ks.map((k) => sum(all.filter((x) => x.date.slice(0, 7) === k), 'price'));
      while (days.length < 12) days.push(0);
      upTo = ks.length;
    } else {
      days = new Array(daysIn(key)).fill(0);
      for (const x of all) if (x.date.slice(0, 7) === key) days[+x.date.slice(8, 10) - 1] += x.price;
      if (key === today.slice(0, 7)) upTo = +today.slice(8, 10);
    }
    return { values: rows.map((x) => x.t), counts: rows.map((x) => x.n), days, upTo, inks: rows.length && rows.every((x) => x.p) ? rows.map((x) => '--p-' + (COLORS.includes(x.p.color) ? x.p.color : 'blue')) : null };
  }
  const numSize = (t) => (t.length > 12 ? ' xl' : t.length > 10 ? ' l' : t.length > 8 ? ' m' : '');
  function homeHero(ps, ts, who, rows) {
    const items = sum(ps, 'price'), tax = sum(ts, 'tax'), total = r2(items + tax), data = sealData(month, ps, ts, rows);
    const cv = h('canvas', { class: 'seal', role: 'img', 'aria-label': rows.length ? `${fmtMonth(month)}: ${money(total)}. ${rows.map((x) => `${x.name} ${money(x.t)}`).join(', ')}.` : `Nothing spent in ${fmtMonth(month)} yet.` });
    const top = h('span', { class: 'seal-top' }), num = h('strong', { class: 'seal-num receipt-num' }), sub = h('span', { class: 'seal-sub' });
    const tb = mainBudget(), st = tb && budgetLive(tb) && month === thisMonth() ? budgetState(tb) : null;
    const say = (a, b, c) => { top.textContent = a; num.textContent = b; num.className = 'seal-num receipt-num' + numSize(b); sub.textContent = c; };
    const n = new Set(ps.map(rowKey)).size;
    const calm = (roll) => {
      const inM = month === 'all' ? '' : ` in ${MONTHS[+month.slice(5, 7) - 1]}`;
      say(who ? `${who.name} spent` : `Spent${inM}`, money(total), !ps.length ? 'Nothing yet' : st ? (st.left >= 0 ? `${moneyWhole(st.left)} left` : `${moneyWhole(-st.left)} over`) : plural(n, 'receipt'));
      if (roll) animateNumber(num, total);
    };
    const legs = () => document.querySelector('.legs');
    const show = (i, day) => {
      homeFocus = i;
      homeSeal.light(i, day);
      if (i != null) say(rows[i].name, money(rows[i].t), `${pct(rows[i].t, items)}% of ${month === 'all' ? 'everything' : 'the month'}`);
      else if (day != null) say(month === 'all' ? 'That month' : fmtLong(`${month}-${String(day + 1).padStart(2, '0')}`), money(r2(data.days[day] || 0)), data.days[day] ? 'with tax' : 'Nothing spent');
      else calm(false);
      if (legs()) { legs().classList.toggle('focus', i != null); [...legs().querySelectorAll('.leg-row')].forEach((b, k) => { const on = k === i; b.setAttribute('aria-expanded', String(on)); if (b.nextElementSibling && b.nextElementSibling.classList.contains('leg-more')) b.nextElementSibling.remove(); if (on) b.after(rows[i].open()); }); }
    };
    homeHero.show = show;
    cv.addEventListener('click', (e) => { const hit = homeSeal.at(e.clientX, e.clientY); haptic('tick'); if (hit && hit.ring != null && hit.ring !== homeFocus && rows[hit.ring]) show(hit.ring, null); else if (hit && hit.day != null) show(null, hit.day); else show(null, null); });
    // on a computer, pointing at the seal is enough
    cv.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { const hit = homeSeal.at(e.clientX, e.clientY); cv.style.cursor = hit ? 'pointer' : ''; } });
    calm(true);
    const key = [month, scopeId() || 'all', homeBy, Math.round(total * 100), rows.length].join('|');
    requestAnimationFrame(() => {
      if (!cv.isConnected) return;
      homeSeal.attach(cv);
      homeSeal.set(data, sealShown == null ? 'draw' : sealShown !== key ? 'morph' : false);
      sealShown = key;
    });
    let budget = null;
    if (st) {
      const last = daysIn(month);
      budget = h('button', { type: 'button', class: 'allow', onclick: () => setTab('budgets') },
        h('b', { text: st.left > 0 && st.daysLeft ? `${moneyWhole(st.perDay)} a day until the ${last}${last === 31 ? 'st' : last === 30 || last === 28 || last === 29 ? 'th' : ''}` : STATUS_TXT[st.status] }),
        h('span', { text: `of ${moneyWhole(tb.amount)}` }), budgetBar(tb, st));
    } else if (month === thisMonth() && !tb) budget = h('button', { type: 'button', class: 'allow none', onclick: () => setTab('budgets') }, who ? `Give ${who.name} a budget` : 'Set a monthly budget');
    return h('section', { class: 'hero', id: 'hero' },
      h('div', { class: 'seal-box' }, cv, h('div', { class: 'seal-mid' }, top, num, sub),
        h('div', { class: 'seal-info' }, infoBtn(`This seal is drawn from ${month === 'all' ? 'everything you\u2019ve tracked' : fmtMonth(month)}. Each ring is ${homeBy === 'who' ? 'a person' : 'a category'}, thicker when more was spent, with the biggest on the outside. The edge has a petal for each ${month === 'all' ? 'month' : 'day'}. Tap a ring or a petal to see its amount.`, 'How to read the seal'))),
      budget);
  }
  function homeRows(ps, who) {
    if (homeBy === 'who' && !who) {
      const its = profiles.map((p) => { const mine = ps.filter((x) => x.profile_id === p.id); return { name: p.name, t: sum(mine, 'price'), n: mine.length, p }; }).filter((x) => x.t > 0).sort((a, b) => b.t - a.t);
      return sealRows(its);
    }
    return sealRows(byCategory(ps));
  }
  function homeLegend(ps, ts, who, rows) {
    const flip = (k, label) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(homeBy === k), text: label, onclick: () => { if (homeBy === k) return; homeBy = k; homeFocus = null; haptic('tick'); render(); } });
    const more = (x) => () => h('div', { class: 'leg-more' }, h('span', { text: x.more ? x.more.map((y) => y.name).join(', ') : `${plural(x.n, 'item')}, ${pct(x.t, sum(ps, 'price'))}%` }),
      h('button', { type: 'button', class: 'link', text: x.p ? `Open ${x.p.name}\u2019s tab` : 'See what\u2019s in it', onclick: () => { if (x.p) setWho(x.p.id); else { openCats.clear(); if (x.cat) openCats.add(x.cat.name); setTab('categories'); } } }));
    rows.forEach((x) => { x.open = more(x); });
    return h('section', { class: 'where' },
      h('div', { class: 'flip', role: 'tablist', 'aria-label': 'Split the month by' }, homeBy === 'who' && who ? flip('cat', 'Where it went') : flip('cat', 'Where it went'), who || profiles.length < 2 ? null : flip('who', 'Who spent it'),
        ps.length ? h('button', { type: 'button', class: 'barcode-btn', 'aria-label': `Share ${fmtMonth(month)}`, onclick: () => openQr(month, ps, ts) }, icon('share')) : null),
      rows.length ? h('div', { class: 'legs' }, rows.map((x, i) => h('button', { type: 'button', class: 'leg-row', c: x.p ? colorVar(x.p.color) : inkVar(i), 'aria-expanded': 'false', onclick: () => { haptic('tick'); homeHero.show(homeFocus === i ? null : i, null); } },
        h('span', { class: 'leg-ring', 'aria-hidden': 'true' }), h('span', { text: x.name }), h('span', { class: 'leg-amt', text: money(x.t) }))))
        : h('p', { class: 'note', text: who ? `Nothing for ${who.name} in ${fmtMonth(month)} yet.` : `Nothing in ${fmtMonth(month)} yet. Add a receipt and the seal starts to fill in.` }));
  }
  // Everything that wants attention, one line each. Nothing to say, nothing shown.
  function homeNotes() {
    const out = [], now = new Date(), line = (ic, title, sub, go, c, cls) => h('button', { type: 'button', class: 'note-row' + (cls ? ' ' + cls : ''), c, onclick: go }, typeof ic === 'string' ? icon(ic) : ic, h('span', null, title, sub ? h('small', { text: sub }) : null), icon('chev'));
    const y = now.getMonth() === 11 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : null;
    if (y && purchases.some((p) => p.date.slice(0, 4) === String(y) && !isSubCharge(p))) {
      const cv = h('canvas', { 'aria-hidden': 'true' });
      requestAnimationFrame(() => { if (cv.isConnected) Engrave.stamp(cv, { values: [5, 4, 3], counts: [2, 5, 1], days: new Array(12).fill(1) }); });
      out.push(line(cv, `Your ${y} in review`, 'The whole year, one tap at a time', () => openReview('year', String(y)), null, 'review-banner'));
    }
    for (const a of homeAlerts()) out.push(line(a.icon, a.title, a.sub, a.go, a.c, 'alert-row'));
    if (now.getDate() <= 7) {
      const last = new Date(now.getFullYear(), now.getMonth() - 1, 1), key = iso(last).slice(0, 7), ps = purchases.filter((p) => p.date.slice(0, 7) === key);
      if (ps.length) out.push(line('calendar', `${MONTHS[last.getMonth()]} came to ${money(r2(sum(ps, 'price') + sum(taxes.filter((t) => t.date.slice(0, 7) === key), 'tax')))}`, 'See the month in review', () => openReview('month', key), null, 'recap'));
    }
    const tips = visibleTips(), save = tips.reduce((t, x) => t + (x.save || 0), 0), top = tips.find((x) => x.save >= 1) || tips[0];
    if (top) out.push(line('piggy', save >= 1 ? `You could save about ${moneyWhole(save)} a month` : top.title, save >= 1 ? top.title : null, () => setTab('save'), 'var(--good)', 'w-save'));
    const streak = streakNow();
    if (streak >= 2) out.push(line('flame', `${plural(streak, 'day')} without spending`, null, () => setTab('badges'), 'var(--shift)', 'w-streak'));
    return out.length ? h('section', { class: 'attention' }, h('div', { class: 'section-head' }, h('h2', { text: 'Worth a look' })), h('div', { class: 'notes' }, out)) : null;
  }
  function receiptRow(s) {
    const p = profileById(s.profile_id) || { name: '?', color: 'blue' }, c = colorVar(p.color);
    const total = r2(sum(s.items, 'price') + sum(s.taxes, 'tax'));
    const subOnly = s.items.length && s.items.every(isSubCharge);
    return h('button', { class: 'rrow', onclick: () => { if (subOnly) { query = (s.store || '').toLowerCase(); setTab('receipts'); } else openReceipt(s); } },
      h('span', { class: 'rrow-main' }, h('b', { text: s.store || 'No store' }), h('small', null, h('span', { class: 'who', c }, dot(c), p.name), h('span', { text: fmtLong(s.date) }))),
      h('span', { class: 'rrow-amt', text: money(total) }));
  }
  function viewHome() {
    if (!profiles.length) return [h('section', { class: 'card welcome' },
      h('h2', { text: 'Start with a profile' }),
      h('p', { text: 'A profile is anyone or anything you want a separate total for: you, a partner, the household, a side business.' }),
      h('button', { class: 'btn primary', text: 'Create your first profile', onclick: () => openProfileSheet(null) }),
      mode === 'remote' && !imported && h('button', { class: 'link', text: 'Used the Family Spending app before? Bring your data over', onclick: () => setTab('data') }))];
    const ps = purchases.filter((p) => inMonth(p.date)), ts = taxes.filter((t) => inMonth(t.date));
    const who = scopeId() && profileById(scopeId()), rows = homeRows(ps, who);
    homeFocus = null;
    const slips = buildSlips(ps, ts).slice(0, 4);
    return [h('div', { class: 'home' }, homeHero(ps, ts, who, rows),
      h('div', { class: 'home-side' }, homeLegend(ps, ts, who, rows), homeNotes(),
        slips.length ? h('section', null, h('div', { class: 'section-head' }, h('h2', { text: 'Latest receipts' }), h('button', { class: 'link', text: 'See all', onclick: () => setTab('receipts') })), h('div', { class: 'rlist' }, slips.map(receiptRow))) : null))];
  }

  // ---------- RECEIPTS ----------
  let rFilter = null; // null, 'check', or 'tag:Work'
  function receiptList() {
    const box = h('div', { class: 'slips', id: 'slip-list' });
    const mine = (x) => (rFilter || inMonth(x.date)) && (filterProfile === 'all' || x.profile_id === filterProfile);
    let list = buildSlips(purchases.filter(mine), taxes.filter(mine));
    if (rFilter === 'check') list = list.filter((x) => x.meta && x.meta.needs_check);
    else if (rFilter) { const t = rFilter.slice(4); list = list.filter((x) => x.meta && (x.meta.tags || []).includes(t)); }
    if (query) list = list.map((s) => {
      const m = s.meta;
      if (s.store.toLowerCase().includes(query) || (m && ((m.note || '').toLowerCase().includes(query) || (m.tags || []).some((t) => t.toLowerCase().includes(query))))) return s;
      const its = s.items.filter((i) => i.item.toLowerCase().includes(query) || catInfo(i.category).name.toLowerCase().includes(query));
      return its.length ? { ...s, items: its, taxes: [], partial: true } : null;
    }).filter(Boolean);
    const who = scopeId() && allData().profiles.find((p) => p.id === scopeId());
    if (!list.length) box.append(h('div', { class: 'card empty', text: query ? 'No items match that search.' : rFilter === 'check' ? 'Nothing to check. Every scan looks right.' : rFilter ? `No receipts tagged ${rFilter.slice(4)}.` : who ? `No receipts for ${who.name} in ${fmtMonth(month)}.` : `No receipts in ${fmtMonth(month)}.` }));
    const fold = !editing && !query && list.length > 2;
    let day = null;
    for (const s of list) {
      if (fold && s.date !== day) { day = s.date; box.append(h('h3', { class: 'slip-day', text: s.date === iso(new Date()) ? 'Today' : fmtLong(s.date) + (rFilter && s.date.slice(0, 4) !== iso(new Date()).slice(0, 4) ? ', ' + s.date.slice(0, 4) : '') })); }
      box.append(slipEl(s, { edit: editing, fold }));
    }
    return box;
  }
  function viewReceipts() {
    const who = scopeId() && profileById(scopeId());
    const search = h('input', { class: 'input search', id: 'receipt-search', type: 'search', placeholder: 'Search receipts', 'aria-label': 'Search receipts', value: query });
    search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); $('slip-list').replaceWith(receiptList()); });
    const mine = (x) => inMonth(x.date) && (filterProfile === 'all' || x.profile_id === filterProfile);
    const total = r2(sum(purchases.filter(mine), 'price') + sum(taxes.filter(mine), 'tax'));
    // filters: scans to check and tags, each across every month
    const checkN = buildSlips(purchases, taxes).filter((x) => x.meta && x.meta.needs_check && (filterProfile === 'all' || x.profile_id === filterProfile)).length;
    const used = [...new Set(rmeta.flatMap((m) => m.tags || []))].sort();
    if (rFilter === 'check' && !checkN) rFilter = null;
    if (rFilter && rFilter !== 'check' && !used.includes(rFilter.slice(4))) rFilter = null;
    const fchip = (key, label) => h('button', { type: 'button', class: 'chip' + (key === 'check' ? ' warn' : ''), 'aria-pressed': String(rFilter === key), text: label, onclick: () => { rFilter = rFilter === key ? null : key; render(); } });
    const filters = checkN || used.length ? h('div', { class: 'chips rfilters', role: 'group', 'aria-label': 'Filter receipts' }, checkN ? fchip('check', `To check (${checkN})`) : null, used.map((t) => fchip('tag:' + t, t))) : null;
    return [
      h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: who ? `${who.name}'s receipts` : 'Receipts' }), h('span', { class: 'note mono', text: rFilter ? 'All months' : money(total) + ' with tax' })),
      h('div', { class: 'tools' }, search, h('button', { class: 'toggle', 'aria-pressed': String(editing), text: editing ? 'Done' : 'Edit', onclick: () => { editing = !editing; render(); } })),
      filters,
      receiptList(),
    ];
  }

  // ---------- INSIGHTS ----------
  function viewInsights() {
    const ps = purchases.filter((p) => inMonth(p.date)), ts = taxes.filter((t) => inMonth(t.date));
    const who = scopeId() && profileById(scopeId());
    const INS_TITLE = { save: 'Ways to save', spending: 'Spending', categories: 'Categories', stores: 'Stores & prices', months: 'Months & tax', badges: 'Streaks & badges' };
    const insHead = h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: INS_TITLE[insSeg] }));
    if (!purchases.length) return [insHead, subNav('insights'), h('div', { class: 'card empty', text: who ? `${who.name}'s insights show up here once ${who.name} has a receipt.` : 'Insights show up here once you add a receipt.' })];
    const all = sum(ps, 'price');
    const totalOf = (key) => r2(sum(purchases.filter((p) => p.date.slice(0, 7) === key), 'price') + sum(taxes.filter((t) => t.date.slice(0, 7) === key), 'tax'));
    const prevKey = month === 'all' ? null : iso(new Date(+month.slice(0, 4), +month.slice(5, 7) - 2, 1)).slice(0, 7);
    const prevPs = prevKey ? purchases.filter((p) => p.date.slice(0, 7) === prevKey) : [];
    const prevName = prevKey ? MONTHS[+prevKey.slice(5, 7) - 1] : '';
    const legend = () => (who ? null : h('div', { class: 'legend' }, profiles.map((p) => h('span', null, dot(colorVar(p.color)), p.name))));
    const splitNote = who ? 'Before tax.' : 'Before tax, split by profile.';

    // ---- overview ----
    const now = new Date(), thisKey = iso(now).slice(0, 7);
    const spent = r2(all + sum(ts, 'tax'));
    const prevTotal = prevKey ? totalOf(prevKey) : 0;
    let spanDays;
    if (month === 'all') { const ds = ps.map((p) => p.date).sort(); spanDays = ds.length ? Math.round((parseIso(ds[ds.length - 1]) - parseIso(ds[0])) / 864e5) + 1 : 1; }
    else spanDays = month === thisKey ? now.getDate() : new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
    const perDay = spent / Math.max(1, spanDays);
    const inMonthDays = month === 'all' ? 0 : new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
    const receiptsN = new Set(ps.map(rowKey)).size;
    const delta = (cur, prev, label) => {
      if (!(prev > 0)) return null;
      const d = (cur - prev) / prev, up = d > 0.005, down = d < -0.005;
      return h('span', { class: 'delta ' + (up ? 'up' : down ? 'down' : '') }, up || down ? icon(up ? 'up' : 'down') : null, `${Math.abs(Math.round(d * 100))}% vs ${label}`);
    };
    const kpi = (label, value, sub) => h('div', { class: 'kpi' }, h('span', { class: 'k-label', text: label }), h('span', { class: 'k-val', text: value }), sub ? h('span', { class: 'k-sub' }, sub) : null);
    const biggest = ps.filter((p) => !isSubCharge(p)).slice().sort((a, b) => b.price - a.price)[0];
    const projected = month === thisKey && now.getDate() < inMonthDays ? r2(perDay * inMonthDays) : null;
    const overview = h('section', { class: 'card' },
      h('div', { class: 'kpis' },
        kpi(month === 'all' ? 'Spent, all time' : 'Spent with tax', money(spent), month === thisKey && prevKey ? delta(spent, totalOf(prevKey) * (now.getDate() / Math.max(1, new Date(+prevKey.slice(0, 4), +prevKey.slice(5, 7), 0).getDate())), `${prevName} so far`) : delta(spent, prevTotal, prevName)),
        kpi('Per day', money(perDay), month === 'all' ? `over ${plural(spanDays, 'day')}` : `over ${plural(spanDays, 'day')}`),
        projected != null ? kpi('On pace for', money(projected), `by ${MON[now.getMonth()]} ${inMonthDays}`) : kpi(prevKey ? `${prevName} total` : 'Months tracked', prevKey ? money(prevTotal) : String(new Set(purchases.map((p) => p.date.slice(0, 7))).size), null),
        kpi('Receipts', String(receiptsN), plural(ps.length, 'item'))),
      biggest ? h('p', { class: 'k-foot' }, 'Biggest purchase: ', h('b', { text: biggest.item }), ` at ${biggest.store || 'a store'}, ${money(biggest.price)} on ${fmtDate(biggest.date)}`) : null);

    // ---- highlights: short plain-language findings ----
    const notes = [];
    const catTotals = (arr) => { const m = {}; for (const p of arr) { const c = catInfo(p.category).name; m[c] = (m[c] || 0) + p.price; } return m; };
    const ct = catTotals(ps), pct0 = catTotals(prevPs);
    const topCat = Object.entries(ct).sort((a, b) => b[1] - a[1])[0];
    if (topCat && all > 0) notes.push([catInfo(topCat[0]).icon, catInfo(topCat[0]).c, `${topCat[0]} took the biggest share: ${money(topCat[1])}, ${pct(topCat[1], all)}% of what you spent before tax.`]);
    if (prevPs.length) {
      const ch = Object.keys({ ...ct, ...pct0 }).map((c) => ({ c, d: (ct[c] || 0) - (pct0[c] || 0) })).filter((x) => Math.abs(x.d) >= 5).sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
      if (ch) notes.push([ch.d > 0 ? 'up' : 'down', ch.d > 0 ? 'var(--bad)' : 'var(--good)', `${ch.c} ${ch.d > 0 ? 'went up' : 'came down'} ${money(Math.abs(ch.d))} from ${prevName}${month === thisKey ? ' (the month isn\'t over yet)' : ''}.`]);
    }
    const visits = {}; for (const p of ps) if (!isSubCharge(p) && p.store) (visits[p.store] = visits[p.store] || new Set()).add(p.date);
    const topStore = Object.entries(visits).sort((a, b) => b[1].size - a[1].size)[0];
    if (topStore && topStore[1].size > 1) notes.push(['cart', 'var(--accent)', `You shopped at ${topStore[0]} ${topStore[1].size} times, spending ${money(sum(ps.filter((p) => p.store === topStore[0]), 'price'))}.`]);
    const subSpent = sum(ps.filter(isSubCharge), 'price');
    if (subSpent > 0) notes.push(['repeat', 'var(--c-bills)', `Subscriptions were ${money(subSpent)}, ${pct(subSpent, all)}% of spending.`]);
    else if (subscriptions.some((x) => x.active)) notes.push(['repeat', 'var(--c-bills)', `Your subscriptions cost about ${money(subscriptions.filter((x) => x.active).reduce((t, x) => t + perMonth(x), 0))} a month.`]);
    const wk = [0, 0, 0, 0, 0, 0, 0]; for (const p of ps) if (!isSubCharge(p)) wk[parseIso(p.date).getDay()] += p.price;
    const wd = wk.indexOf(Math.max(...wk));
    if (ps.length >= 8 && wk[wd] > 0) notes.push(['insights', 'var(--c-shopping)', `${['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'][wd]} are your biggest spending day (${pct(wk[wd], all)}% of the total).`]);
    const highlights = notes.length ? card('Highlights', null, h('ul', { class: 'hl' }, notes.slice(0, 5).map(([ic, c, t]) => h('li', { c }, h('span', { class: 'hl-ic' }, icon(ic)), h('span', { text: t }))))) : null;

    // ---- trend: the last 12 months with data ----
    const have = [...new Set(purchases.map((p) => p.date.slice(0, 7)).concat(taxes.map((t) => t.date.slice(0, 7))))].sort();
    const keys = [];
    if (have.length) { const last = have[have.length - 1] > thisKey ? have[have.length - 1] : thisKey; let [y, m] = last.split('-').map(Number);
      for (let i = 0; i < 12; i++) { const k = `${y}-${String(m).padStart(2, '0')}`; if (k < have[0]) break; keys.unshift(k); if (--m === 0) { m = 12; y--; } } }
    const tvals = keys.map((k) => ({ k, v: totalOf(k) })), tmax = Math.max(1, ...tvals.map((x) => x.v));
    const done = tvals.filter((x) => x.k !== thisKey), avg = done.length ? done.reduce((t, x) => t + x.v, 0) / done.length : 0;
    const trend = cardI('Monthly trend', avg ? `With tax. Average ${money(avg)} a month${keys.includes(thisKey) ? ', not counting this month' : ''}. Tap a month to open it.` : 'With tax. Tap a month to open it.',
      h('div', { class: 'trend' + (tvals.length > 7 ? ' many' : ''), style: { gridTemplateColumns: `repeat(${tvals.length}, minmax(0, 1fr))` } },
        avg ? h('i', { class: 'trend-avg', style: { bottom: `calc(26px + ${(avg / tmax) * 130}px)` }, title: 'Average' }) : null,
        tvals.map((x) => h('button', { class: 'tbar', disabled: !x.v, 'aria-current': String(month === x.k), 'aria-label': `${fmtMonth(x.k)}: ${money(x.v)}`, onclick: () => { month = month === x.k ? 'all' : x.k; render(); window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); } },
          h('span', { class: 'tval' + (x.k === month || x.v === tmax ? '' : ' minor'), text: x.v ? cur() + compact(x.v * rate()) : '' }),      // a phone has room for the picked month and the biggest one
          h('span', { class: 'tcol' + (x.k === thisKey ? ' partial' : '') }, h('i', { style: { height: x.v ? Math.max(3, (x.v / tmax) * 130) + 'px' : '0px' } })),
          h('span', { class: 'tlbl', text: MON[+x.k.slice(5, 7) - 1] })))));

    // ---- what you buy most ----
    const norm = itemKey, qty = itemQty;
    const im = new Map();
    for (const p of ps) { if (isSubCharge(p) || p.price <= 0) continue; const k = norm(p.item); if (!k || /^(bag|bag charge|lunch|tax)$/.test(k)) continue; const o = im.get(k) || { name: itemName(p.item), n: 0, total: 0, stores: new Set() }; o.n += qty(p.item); o.total += p.price; o.stores.add(p.store); im.set(k, o); }
    const top = [...im.values()].filter((o) => o.n > 1).sort((a, b) => b.n - a.n || b.total - a.total).slice(0, 8);
    const buys = top.length ? cardI('What you buy most', 'Items bought more than once, before tax.', h('div', { class: 'buys' }, top.map((o) => h('div', { class: 'buy' },
      h('span', { class: 'buy-n', text: '×' + o.n }), h('span', { class: 'buy-name' }, o.name, h('small', { text: `${[...o.stores].slice(0, 2).join(', ')} · about ${money(o.total / o.n)} each` })), h('span', { class: 'buy-amt', text: money(o.total) }))))) : null;

    // categories
    const cats = h('div', { class: 'cats' });
    const rows = CATS.map((c) => ({ c, its: ps.filter((p) => catInfo(p.category).name === c.name) })).filter((r) => r.its.length).map((r) => ({ ...r, total: sum(r.its, 'price') })).sort((a, b) => b.total - a.total);
    const cmax = Math.max(1, ...rows.map((r) => r.total));
    for (const r of rows) {
      const open = openCats.has(r.c.name);
      const was = pct0[r.c.name] || 0, diff = r.total - was;
      const chg = prevPs.length && Math.abs(diff) >= 1 ? h('span', { class: 'chg ' + (diff > 0 ? 'up' : 'down') }, icon(diff > 0 ? 'up' : 'down'), `${money(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${prevName}`) : null;
      const sub = h('span', { class: 'cat-sub' }, h('span', { text: plural(r.its.length, 'item') }), chg);
      cats.append(h('button', { class: 'cat-row', c: r.c.c, 'aria-expanded': String(open), onclick: () => { open ? openCats.delete(r.c.name) : openCats.add(r.c.name); render(); } },
        h('span', { class: 'cat-icon' }, icon(r.c.icon)),
        h('span', { class: 'cat-name' }, r.c.name, h('span', { class: 'chev', text: '›', 'aria-hidden': 'true' })),
        h('span', { class: 'cat-amt', text: money(r.total) }),
        sub, h('span', { class: 'cat-share', text: pct(r.total, all) + '%' }),
        h('span', { class: 'cat-bar' }, h('i', { style: { width: Math.max(2, (Math.max(0, r.total) / cmax) * 100) + '%' } }))));
      if (open) cats.append(h('div', { class: 'cat-items' }, r.its.slice().sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price).map((x) =>
        h('div', { class: 'cat-item' }, h('span', { class: 'd', text: fmtDate(x.date) }), h('span', { class: 'n' }, x.item, h('small', { text: `${(profileById(x.profile_id) || {}).name || ''} · ${x.store || ''}` })), h('span', { class: 'p', text: money(x.price) })))));
    }
    if (!rows.length) cats.append(h('p', { class: 'empty', text: `Nothing in ${fmtMonth(month)}.` }));

    // tax
    const stat = (cls, a, b, c, d) => h('div', { class: 'stat ' + cls }, a, h('span', { text: b }), h('span', { text: c }), h('span', { text: d }));
    const stats = h('div', { class: 'stats' }, stat('head', h('span', { text: 'Who' }), 'Items', 'Tax', 'With tax'));
    for (const p of profiles) {
      const i = sum(ps.filter((x) => x.profile_id === p.id), 'price'), t = sum(ts.filter((x) => x.profile_id === p.id), 'tax');
      stats.append(stat('', h('span', { class: 'nm' }, dot(colorVar(p.color)), h('b', { text: p.name })), money(i), money(t), money(r2(i + t))));
    }
    if (!who) stats.append(stat('total', h('span', { text: 'Everyone' }), money(all), money(sum(ts, 'tax')), money(r2(all + sum(ts, 'tax')))));

    // months
    const monthCoin = (k) => {
      const cv = h('canvas', { class: 'tinted', 'aria-hidden': 'true' }), mp = purchases.filter((p) => p.date.slice(0, 7) === k);
      if (curAccent() === 'gold' || !isPro()) wear(cv, inkFor(k));
      return paintLater(cv, () => Engrave.stamp(cv, sealData(k, mp, taxes.filter((t) => t.date.slice(0, 7) === k), sealRows(byCategory(mp)))));
    };
    const mm = new Map();
    const get = (k) => mm.get(k) || (mm.set(k, { k, by: {}, tax: 0, total: 0 }), mm.get(k));
    for (const p of purchases) { const o = get(p.date.slice(0, 7)); o.by[p.profile_id] = (o.by[p.profile_id] || 0) + p.price; o.total += p.price; }
    for (const t of taxes) get(t.date.slice(0, 7)).tax += t.tax;
    const months = h('div', { class: 'months' }, [...mm.values()].sort((a, b) => b.k.localeCompare(a.k)).map((r) =>
      h('button', { class: 'month-row', 'aria-current': String(month === r.k), 'aria-label': `${fmtMonth(r.k)}: ${money(r2(r.total + r.tax))}`, onclick: () => { month = month === r.k ? 'all' : r.k; render(); window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); } },
        monthCoin(r.k), h('span', { class: 'mname', text: r.k.slice(0, 4) === iso(now).slice(0, 4) ? MONTHS[+r.k.slice(5, 7) - 1] : `${MON[+r.k.slice(5, 7) - 1]} ${r.k.slice(0, 4)}` }), h('span', { class: 'mtot', text: money(r2(r.total + r.tax)) }),
        h('span', { class: 'msub' }, profiles.filter((p) => r.by[p.id]).slice(0, 5).map((p) => h('span', null, dot(colorVar(p.color)), money(r2(r.by[p.id])))), h('span', { text: 'tax ' + money(r2(r.tax)) })))));

    // stores & days
    const group = (keyFn) => { const m = new Map(); for (const p of ps) { const k = keyFn(p); const o = m.get(k) || { k, by: {}, total: 0 }; o.by[p.profile_id] = (o.by[p.profile_id] || 0) + p.price; o.total += p.price; m.set(k, o); } return [...m.values()].map((o) => ({ ...o, total: r2(o.total) })); };
    const cmp = { high: (a, b) => b.total - a.total, low: (a, b) => a.total - b.total, az: (a, b) => a.k.localeCompare(b.k) }[storeSort];
    const srows = group((p) => p.store || 'No store').sort(cmp), smax = Math.max(1, ...srows.map((r) => r.total));
    const stores = h('div', { class: 'stores' }, (storesAll ? srows : srows.slice(0, 8)).map((r) => h('div', { class: 'store' },
      avatar(r.k, 'var(--accent)'), h('span', { class: 'store-name', text: r.k }), h('span', { class: 'store-amt', text: money(r.total) }),
      h('div', { class: 'track' }, profiles.filter((p) => r.by[p.id] > 0).map((p) => h('i', { c: colorVar(p.color), style: { width: (r.by[p.id] / smax) * 100 + '%' }, title: `${p.name} ${money(r2(r.by[p.id]))}` }))))));
    const sortSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Sort stores' }, [['high', 'Most'], ['low', 'Least'], ['az', 'A–Z']].map(([k, label]) => h('button', { 'aria-pressed': String(storeSort === k), text: label, onclick: () => { storeSort = k; render(); } })));
    const storeCard = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('div', null, h('h2', { class: 'with-info' }, 'By store', infoBtn(splitNote, 'About By store'))), sortSeg), srows.length ? stores : h('p', { class: 'empty', text: `Nothing in ${fmtMonth(month)}.` }),
      srows.length > 8 ? h('button', { class: 'link more-link', text: storesAll ? 'Show fewer' : `Show all ${srows.length} stores`, onclick: () => { storesAll = !storesAll; render(); } }) : null, legend());

    const drows = group((p) => p.date).sort((a, b) => a.k.localeCompare(b.k)), dmax = Math.max(1, ...drows.map((r) => r.total)), dtop = drows.map((r) => r.total).sort((a, b) => b - a)[Math.min(2, drows.length - 1)];
    const days = h('div', { class: 'days' }, drows.map((r) => h('div', { class: 'day', title: `${fmtDate(r.k)}: ${money(r.total)}` },
      h('span', { class: 'day-amt', text: r.total >= dtop ? cur() + Math.round(r.total * rate()).toLocaleString('en-US') : '' }),
      h('div', { class: 'day-col' }, profiles.filter((p) => r.by[p.id] > 0).map((p) => h('i', { c: colorVar(p.color), style: { height: Math.max(2, (r.by[p.id] / dmax) * 110) + 'px' } }))),
      h('span', { class: 'day-lbl', text: month === 'all' ? fmtDate(r.k) : String(+r.k.slice(8, 10)) }))));

    const parts = {
      save: () => [savingsCard(), worthCard()],
      badges: () => viewBadges(),
      spending: () => [overview, highlights, trend, cardI('By day', splitNote, drows.length ? days : h('p', { class: 'empty', text: `Nothing in ${fmtMonth(month)}.` }), legend())],
      categories: () => [card(null, 'Before tax. Tap one to see what\u2019s in it.', cats), buys],
      stores: () => [storeCard, priceTrackerCard()],
      months: () => [cardI('Month by month', 'Every month mints its own seal, in its own ink. Totals are with tax. Tap a month to open it.', months), lookBackCard(), cardI('Tax', 'Sales tax from receipts, kept separate from item totals.', stats), reportCard],
    };
    const reportCard = h('section', { class: 'card report-card' },
        h('div', { class: 'card-head' }, h('div', null, h('h2', { class: 'with-info' }, 'Monthly report', infoBtn(NATIVE ? 'Open Tilly on the web to save a report as a PDF.' : `A one-page summary of ${fmtMonth(month === 'all' ? thisMonth() : month)} to save as a PDF or print.`, 'About the monthly report'))), isPro() ? null : proChip()),
        h('button', { class: 'btn ghost', disabled: NATIVE, onclick: printReport }, icon('download'), 'Save as PDF'));
    return [insHead, subNav('insights'), ...(parts[insSeg] || parts.save)()];
  }

  // ---------- SUBSCRIPTIONS ----------
  const perMonth = (s) => s.amount * CADENCE[s.cadence].mo;
  function viewSubs() {
    const head = h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Subscriptions' }),
      h('button', { class: 'btn primary small', onclick: () => openSubSheet(null) }, icon('plus'), 'New'));
    if (!subscriptions.length) return [head, h('section', { class: 'card welcome' },
      h('span', { class: 'avatar xl round', c: 'var(--accent)' }, icon('repeat')),
      h('h2', { text: 'Track what renews' }),
      h('p', { text: 'Add streaming, the gym, your phone plan or anything else that charges you weekly, monthly or yearly. Tilly adds each charge to Receipts on its date, so your totals stay complete.' }),
      h('button', { class: 'btn primary', text: 'Add a subscription', onclick: () => openSubSheet(null) }))];

    const today = iso(new Date()), in30 = addDays(today, 30);
    const live = subscriptions.filter((s) => s.active && profileById(s.profile_id));
    const mo = live.reduce((t, s) => t + perMonth(s), 0);
    const byP = profiles.map((p) => ({ p, t: live.filter((s) => s.profile_id === p.id).reduce((t, s) => t + perMonth(s), 0) })).filter((x) => x.t > 0);
    const summary = h('section', { class: 'receipt sub-hero' },
      h('div', { class: 'receipt-top' }, h('span', { text: 'Recurring' }), h('span', { text: `${live.length} active` })),
      h('p', { class: 'receipt-label', text: 'About a month' }),
      h('p', { class: 'receipt-num', text: money(mo) }),
      h('p', { class: 'receipt-break', text: `${money(mo * 12)} a year` }),
      byP.length ? h('hr', { class: 'rule' }) : null,
      byP.length ? h('div', { class: 'split' }, byP.map((x) => h('i', { c: colorVar(x.p.color), style: { width: (x.t / mo) * 100 + '%' } }))) : null,
      byP.length ? h('div', { class: 'split-key' }, byP.map((x) => h('span', null, dot(colorVar(x.p.color)), x.p.name, h('b', { text: money(x.t) })))) : null);

    const upcoming = [];
    for (const s of live) { const after = addDays(today, -1) > lastChecked(s) ? addDays(today, -1) : lastChecked(s); for (const d of occurrencesBetween(s, after, in30, 10)) upcoming.push({ s, d }); }
    upcoming.sort((a, b) => a.d.localeCompare(b.d) || b.s.amount - a.s.amount);
    const soon = card('Next 30 days', upcoming.length ? `${plural(upcoming.length, 'charge')} · ${money(upcoming.reduce((t, x) => t + x.s.amount, 0))}` : null,
      upcoming.length ? h('div', { class: 'upcoming' }, upcoming.slice(0, 12).map(({ s, d }) => {
        const days = Math.round((parseIso(d) - parseIso(today)) / 864e5);
        return h('div', { class: 'up-row' },
          h('span', { class: 'up-date' }, h('b', { text: String(parseIso(d).getDate()) }), h('small', { text: MON[parseIso(d).getMonth()] })),
          h('span', { class: 'up-name' }, s.name, h('small', { text: days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `In ${days} days` })),
          h('span', { class: 'up-amt', text: money(s.amount) }));
      })) : h('p', { class: 'empty', text: 'Nothing renews in the next 30 days.' }));

    const rows = subscriptions.slice().sort((a, b) => (b.active - a.active) || perMonth(b) - perMonth(a));
    const list = card('All subscriptions', 'Each charge is added to Receipts automatically. Tap one to edit or pause it.',
      h('div', { class: 'sub-list' }, rows.map((s) => {
        const p = profileById(s.profile_id), nx = nextCharge(s);
        return h('button', { class: 'sub-row' + (s.active ? '' : ' paused'), onclick: () => openSubSheet(s) },
          h('span', { class: 'avatar round solid', c: pColor(s.profile_id), text: initial(s.name) }),
          h('span', { class: 'sub-main' }, h('b', { text: s.name }), h('small', { text: [p ? p.name : '', CADENCE[s.cadence].word, s.active ? (nx ? 'Next ' + fmtDate(nx) : '') : 'Paused'].filter(Boolean).join(' · ') })),
          h('span', { class: 'sub-amt' }, money(s.amount), h('small', { text: '/' + CADENCE[s.cadence].per })));
      })));
    return [head, summary, soon, list];
  }

  let subEditing = null, subCadence = 'monthly', subFor = null, subActive = true;
  const subCat = catSelect('Bills'); subCat.id = 'sub-cat'; subCat.classList.add('input'); $('sub-cat-slot').replaceWith(subCat);
  function drawSubForm() {
    $('sub-cadence').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === subCadence)));
    $('sub-active').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.v === 'on') === subActive)));
    $('sub-who').replaceChildren(...profiles.map((p) => h('button', { type: 'button', class: 'chip', c: colorVar(p.color), 'aria-pressed': String(subFor === p.id), onclick: () => { subFor = p.id; drawSubForm(); } }, dot(colorVar(p.color)), p.name)));
    $('sub-amount-label').textContent = `Amount (${CUR[cur()].code})`;
    const start = $('sub-start').value, today = iso(new Date());
    let note = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && !subEditing && start <= today) {
      const n = occurrencesBetween({ start_date: start, cadence: subCadence }, addDays(start, -1), today).length;
      note = `${plural(n, 'charge')} from ${fmtDate(start)} up to today will be added to Receipts. Pick a later date to skip past charges.`;
    } else if (subEditing && !subEditing.active && subActive) note = 'Charges from while it was paused are skipped.';
    else if (subEditing) note = 'Changes apply to future charges. Past charges stay in Receipts.';
    $('sub-note').textContent = note;
  }
  function openSubSheet(s) {
    if (!profiles.length) { toast('Create a profile first'); openProfileSheet(null); return; }
    subEditing = s;
    $('sub-title').textContent = s ? 'Edit subscription' : 'New subscription';
    $('sub-save').textContent = s ? 'Save changes' : 'Add subscription';
    $('sub-name').value = s ? s.name : '';
    $('sub-amount').value = s ? (s.amount * rate()).toFixed(CUR[cur()].dp) : '';
    $('sub-start').value = s ? s.start_date : iso(new Date());
    $('sub-start-label').textContent = s ? 'Started' : 'First charge';
    subCadence = s ? s.cadence : 'monthly'; subActive = s ? s.active : true;
    subFor = s ? s.profile_id : scopeId() || (subFor && profileById(subFor) ? subFor : profiles[0].id);
    subCat.value = s ? catInfo(s.category).name : 'Bills';
    $('sub-active-row').hidden = !s;
    $('sub-err').textContent = '';
    const del = $('sub-delete'); del.hidden = !s; del.dataset.armed = ''; del.textContent = 'Delete subscription';
    $('sub-suggest').replaceChildren(...(s ? [] : [['Netflix', 'Bills'], ['Spotify', 'Bills'], ['Gym', 'Personal'], ['Phone plan', 'Bills'], ['Car insurance', 'Transportation'], ['iCloud', 'Bills']]
      .filter(([n]) => !subscriptions.some((x) => x.name.toLowerCase() === n.toLowerCase()))
      .map(([n, c]) => h('button', { type: 'button', text: n, onclick: () => { $('sub-name').value = n; subCat.value = c; if (n === 'Car insurance') subCadence = 'yearly'; drawSubForm(); $('sub-amount').focus(); } }))));
    drawSubForm();
    openSheet('sheet-sub');
    if (!s) $('sub-name').focus();
  }
  $('sub-cadence').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { subCadence = b.dataset.v; drawSubForm(); } });
  $('sub-active').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { subActive = b.dataset.v === 'on'; drawSubForm(); } });
  $('sub-start').addEventListener('input', drawSubForm);
  $('sub-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('sub-name').value.trim(), amt = Number($('sub-amount').value), start = $('sub-start').value;
    const err = (m) => { $('sub-err').textContent = m; };
    if (!name) return err('Give it a name.');
    if (!($('sub-amount').value !== '' && amt >= 0)) return err('Enter how much it costs.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return err('Pick the date of a charge.');
    if (!subFor) return err('Pick whose it is.');
    const row = { name, amount: toUsd(amt), cadence: subCadence, start_date: start, profile_id: subFor, category: subCat.value };
    $('sub-save').disabled = true;
    try {
      if (subEditing) {
        const patch = { ...row, active: subActive };
        if (subActive && !subEditing.active) patch.charged_through = addDays(iso(new Date()), -1);   // skip the paused stretch
        if (start !== subEditing.start_date && start > iso(new Date())) patch.charged_through = null;
        await db().updateSub(subEditing.id, patch);
      } else await db().addSub({ ...row, active: true });
      closeSheets(); toast(subEditing ? 'Subscription saved' : `${name} added`); await refresh();
    } catch { err("Couldn't save it. Try again."); }
    $('sub-save').disabled = false;
  });
  $('sub-delete').addEventListener('click', async () => {
    const del = $('sub-delete'); if (!subEditing) return;
    if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = `Tap again to delete ${subEditing.name}. Past charges stay in Receipts.`; return; }
    del.disabled = true;
    try { await db().deleteSub(subEditing.id); closeSheets(); toast('Subscription deleted'); await refresh(); }
    catch { $('sub-err').textContent = "Couldn't delete it. Try again."; }
    del.disabled = false;
  });

  // ---------- TILLY PRO ----------
  // Pro comes from a 14-day trial, a code, or a paid plan. The server decides (sp_entitlements);
  // the app only reads it, and the database itself enforces the free plan's limits.
  const LIVE = ['trialing', 'active', 'past_due'];
  const PAID = ['stripe', 'apple', 'google'];
  const endsAfter = (ts, grace = 0) => !ts || new Date(ts).getTime() > Date.now() - grace;
  // a trial, a code, a gift or a paid plan
  const baseLive = (e) => !!e && LIVE.includes(e.status) && endsAfter(e.current_period_end, PAID.includes(e.source) ? 3 * 864e5 : 0);
  const paidLive = (e) => baseLive(e) && PAID.includes(e.source) && !!e.current_period_end;
  const lifetimeLive = (e) => baseLive(e) && !e.current_period_end;
  // free months earned with invites
  const bonusLive = (e) => !!(e && e.bonus_until && new Date(e.bonus_until).getTime() > Date.now());
  const proActive = (e) => baseLive(e) || bonusLive(e);
  const proUntil = (e) => { const t = [baseLive(e) && e.current_period_end, bonusLive(e) && e.bonus_until].filter(Boolean).map((x) => new Date(x).getTime()); return t.length ? new Date(Math.max(...t)).toISOString() : null; };
  const isPro = () => (mode === 'demo' ? demoPro : proActive(ent));
  const daysUntil = (ts) => Math.max(0, Math.ceil((new Date(ts).getTime() - Date.now()) / 864e5));
  const proChip = (cls = '') => h('span', { class: 'pro-chip ' + cls, text: 'PRO' });
  const PRO_FEATURES = [
    ['save', 'piggy', 'Every way to save', 'Cheaper stores for things you buy often, price rises, and your full savings plan.'],
    ['prices', 'tag', 'Price tracker', 'The price history of everything you buy, at every store.'],
    ['budgets', 'target', 'Budgets for everything', 'A budget for each category and each person, with alerts before you go over.'],
    ['goals', 'star', 'Unlimited savings goals', 'Save for as many things as you like, with a monthly plan for each.'],
    ['profiles', 'profiles', 'Unlimited profiles', 'Track as many people, pets or side businesses as you need.'],
    ['report', 'doc', 'Monthly PDF reports', 'A clean summary of any month to keep, print or share.'],
    ['colors', 'palette', 'Pro colors', 'Six more accent colors to make Tilly yours.'],
  ];
  async function callBilling(action, extra) {
    const headers = { 'content-type': 'application/json' };
    if (session && session.access_token) headers.authorization = 'Bearer ' + session.access_token;
    const res = await fetch(BILLING_FN, { method: 'POST', headers, body: JSON.stringify({ action, ...extra }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: d.error || 'server_error' };
    return d;
  }
  let paymentsErr = false;
  async function loadPayments() {
    if ((payments != null && !paymentsErr) || mode !== 'remote') return payments;
    try { payments = !!(await callBilling('config')).payments; paymentsErr = false; } catch { payments = false; paymentsErr = true; }
    return payments;
  }
  function requirePro(feature) { if (isPro()) return true; openPaywall(feature); return false; }

  // ---- App Store and Google Play ----
  // Plans: App Store products tilly_pro_monthly and tilly_pro_yearly (one subscription group);
  // Google Play subscription tilly_pro with base plans "monthly" and "yearly".
  const IAP_IDS = { appstore: { month: 'tilly_pro_monthly', year: 'tilly_pro_yearly' }, play: { month: 'tilly_pro', year: 'tilly_pro' } };
  const PLAY_PLANS = { month: 'monthly', year: 'yearly' };
  const STORE_NAME = STORE === 'appstore' ? 'the App Store' : 'Google Play';
  let storeProducts = null, storefront = null, storeSynced = false;
  async function loadStoreProducts() {
    if (!IAP || (storeProducts && storeProducts.month && storeProducts.year)) return storeProducts;
    try {
      const { products } = await IAP.getProducts({ productIdentifiers: [...new Set(Object.values(IAP_IDS[STORE]))], productType: 'subs' });
      const want = STORE === 'play' ? { monthly: 'month', yearly: 'year' } : { [IAP_IDS.appstore.month]: 'month', [IAP_IDS.appstore.year]: 'year' };
      storeProducts = {};
      for (const p of products || []) if (want[p.identifier]) storeProducts[want[p.identifier]] = p;
    } catch (e) { console.warn('store products', e); storeProducts = {}; }
    if (STORE === 'appstore' && storefront == null) { try { storefront = (await IAP.getStorefront()).countryCode || ''; } catch { storefront = ''; } }
    return storeProducts;
  }
  async function storeFn(body) {
    const headers = { 'content-type': 'application/json' };
    if (session && session.access_token) headers.authorization = 'Bearer ' + session.access_token;
    const res = await fetch(STORE === 'appstore' ? APPSTORE_FN : PLAYSTORE_FN, { method: 'POST', headers, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: d.error || 'server_error' };
    return d;
  }
  const ourProduct = (t) => !!t && (STORE === 'appstore' ? Object.values(IAP_IDS.appstore).includes(t.productIdentifier) : t.productIdentifier === 'tilly_pro');
  // The server checks each purchase with Apple or Google before turning Pro on
  function sendPurchase(t, restore) {
    const proof = STORE === 'appstore' ? t.jwsRepresentation : t.purchaseToken;
    if (!proof) return Promise.reject({ code: 'no_proof' });
    return storeFn({ action: 'verify', restore: !!restore, [STORE === 'appstore' ? 'jws' : 'token']: proof });
  }
  // Tells the server what the store says this phone's account has bought.
  // restore = the person tapped Restore purchases, so a subscription may move over from another Tilly account.
  async function syncStore(restore) {
    if (!IAP || mode !== 'remote' || !session || session.offlineOnly) return { found: 0, other: 0 };
    if (restore && STORE === 'appstore') await IAP.restorePurchases().catch(() => {});
    const { purchases: owned } = await IAP.getPurchases({ productType: 'subs', onlyCurrentEntitlements: true });
    let found = 0, other = 0;
    for (const t of (owned || []).filter(ourProduct)) {
      try { await sendPurchase(t, restore); found++; } catch (e) { if (e && e.code === 'other_account') other++; }
    }
    return { found, other };
  }
  async function manageStore() {
    try { await IAP.manageSubscriptions(); }
    catch { toast(STORE === 'appstore' ? 'Open Settings, tap your name, then Subscriptions.' : 'Open Google Play, tap your profile, then Payments & subscriptions.'); }
  }
  const money2 = (n, code) => { try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: code || 'USD' }).format(n); } catch { return '$' + n.toFixed(2); } };

  // ---- Stripe (website, and the Android app from our site) ----
  let awaitingCheckout = false;
  async function stripeCheckout(plan) {
    const { url } = await callBilling('checkout', { plan, from: NATIVE ? 'app' : undefined });
    if (!url) throw {};
    if (NATIVE && Browser) { awaitingCheckout = true; await Browser.open({ url }); }
    else location.href = url;
  }

  let payPlan = 'year', payFeature = null;
  function drawPaywall() {
    const pro = isPro(), e = ent || {}, demoMode = mode === 'demo';
    const store = !!IAP && !demoMode;
    const paid = !demoMode && paidLive(e), lifetime = !demoMode && lifetimeLive(e);
    const freePro = !demoMode && pro && !paid && !lifetime;   // a trial, a code or invite months
    const sp = store ? storeProducts || {} : null;
    const storeReady = store && !!(sp.month && sp.year);
    const canTrial = demoMode ? !pro : !store && !pro && !e.trial_used;
    const live = !demoMode && (store ? storeReady : payments === true);
    const canBuy = live && !paid && !lifetime;
    const until = freePro ? proUntil(e) : null;
    $('pro-title').textContent = freePro ? 'Keep Pro going' : 'Spend smarter with Tilly Pro';
    $('pro-sub').textContent = freePro
      ? `Your free Pro ends ${fmtDay(until)}. Subscribe to keep every Pro feature.`
      : 'Find cheaper stores, catch price rises and keep every category on budget.';
    $('pro-feats').replaceChildren(...PRO_FEATURES.map(([k, ic, t, d]) => h('li', { class: k === payFeature ? 'hi' : '' },
      h('span', { class: 'pf-ic' }, icon(ic)), h('div', null, h('strong', { text: t }), h('span', { text: d })))));
    // prices: the store's own (in the shopper's currency) or ours in US dollars
    const priceOf = (k) => (store ? (sp[k] ? sp[k].priceString : '') : `$${PRO_PRICE[k]}`);
    const amount = (k) => (store ? (sp[k] ? Number(sp[k].price) : 0) : PRO_PRICE[k]);
    const perMonth = store ? (sp.year ? money2(amount('year') / 12, sp.year.currencyCode) : '') : `$${(PRO_PRICE.year / 12).toFixed(2)}`;
    const save = amount('month') ? Math.round((1 - amount('year') / (amount('month') * 12)) * 100) : 0;
    const opt = (k, title, price, sub, badge) => h('button', { type: 'button', role: 'radio', class: 'plan-opt', 'aria-checked': String(payPlan === k), onclick: () => { payPlan = k; drawPaywall(); } },
      h('span', { class: 'po-radio', 'aria-hidden': 'true' }),
      h('span', { class: 'po-main' }, h('b', { text: title }), h('small', { text: sub })),
      h('span', { class: 'po-price' }, badge ? h('em', { text: badge }) : null, h('b', { class: 'mono', text: price })));
    $('plan-pick').replaceChildren(
      opt('year', 'Yearly', priceOf('year'), `${perMonth} a month, billed once a year`, save > 0 ? `Save ${save}%` : null),
      opt('month', 'Monthly', priceOf('month'), 'Billed every month'));
    $('plan-pick').hidden = !canBuy;
    $('pro-trial').hidden = !canTrial;
    $('pro-trial').textContent = demoMode ? 'Turn on Pro in the demo' : 'Start 14-day free trial';
    $('pro-buy').hidden = !canBuy;
    $('pro-buy').className = 'btn ' + (canTrial ? 'ghost' : 'primary');
    const intro = store && sp[payPlan] && sp[payPlan].introductoryPrice;
    const freeIntro = !!intro && Number(intro.price) === 0 && sp[payPlan].introEligibility !== 1;
    $('pro-buy').textContent = freeIntro ? `Try it free, then ${priceOf(payPlan)} a ${payPlan}` : `Subscribe for ${priceOf(payPlan)} a ${payPlan}`;
    // the App Store lets US customers pay on the web instead
    const webPay = STORE === 'appstore' && store && canBuy && payments === true && /^(USA?)$/.test(storefront || '');
    $('pro-web').hidden = !webPay;
    $('pro-restore').hidden = !store;
    $('pro-restore').textContent = 'Restore purchases';
    let soonText = '';
    if (demoMode) soonText = pro ? 'Every Pro feature is on in the demo. In your own account, Pro is free for 14 days.' : '';
    else if (canTrial) soonText = 'No card needed. The trial ends by itself and never charges you.';
    else if (!canBuy && !paid && !lifetime) soonText = store
      ? (storeProducts == null ? 'Getting prices from ' + STORE_NAME + '…' : `Subscriptions aren't available from ${STORE_NAME} right now. Try again later.`)
      : payments == null ? 'Checking for paid plans…' : freePro ? 'Paid plans open soon. Until then, enjoy your free Pro, or use a Pro code.' : 'Paid plans open soon. Have a code? Use it below.';
    $('pro-soon').hidden = !soonText; $('pro-soon').textContent = soonText;
    // codes are redeemed on the website: the App Store and Google Play only allow their own
    $('pro-code-toggle').hidden = demoMode || store || !$('pro-code-row').hidden;
    $('pro-invite').hidden = paid || lifetime;
    const fine = $('pro-fine'), links = 'the <a href="terms.html" data-doc="terms">Terms of Service</a> and <a href="privacy.html" data-doc="privacy">Privacy Policy</a>';
    fine.hidden = demoMode;
    fine.innerHTML = STORE === 'appstore'
      ? `Payment is charged to your Apple Account when you confirm. Your subscription renews automatically at the same price unless it's canceled at least 24 hours before the end of the current period. Manage or cancel it any time in your Apple Account settings. By subscribing, you agree to ${links}.`
      : STORE === 'play'
        ? `Payment is charged to your Google Play account when you confirm. Your subscription renews automatically until you cancel, which you can do any time in Google Play under Payments &amp; subscriptions. By subscribing, you agree to ${links}.`
        : `Secure checkout by Stripe: pay with Apple Pay, Google Pay or any credit or debit card. The free trial ends by itself and never charges you. Paid plans renew automatically until you cancel, and you can cancel any time in Settings. By continuing, you agree to ${links}.`;
  }
  async function openPaywall(feature) {
    payFeature = feature || null;
    $('pro-err').textContent = ''; $('pro-ok').textContent = '';
    $('pro-code').value = ''; $('pro-code-row').hidden = true;
    drawPaywall();
    openSheet('sheet-pro');
    paintLater($('pro-seal'), (cv) => Engrave.stamp(cv, { values: [4, 3, 2, 1.4], counts: [6, 2, 9, 1], days: new Array(20).fill(1) }, { how: 'draw', live: true }));
    if (mode !== 'remote') return;
    const jobs = [];
    if (IAP) jobs.push(loadStoreProducts());
    if ((!IAP || STORE === 'appstore') && (payments == null || paymentsErr)) jobs.push(loadPayments());
    if (jobs.length) { await Promise.all(jobs); if (!$('sheet-pro').hidden) drawPaywall(); }
  }
  $('pro-trial').addEventListener('click', async () => {
    const b = $('pro-trial'), err = $('pro-err');
    b.disabled = true; err.textContent = '';
    try {
      const r = await db().startTrial();
      if (r && r.error) throw { code: r.error };
      closeSheets();
      if (mode === 'remote') await refresh(); else { applyAccent(); render(); }
      toast(mode === 'demo' ? 'Pro is on in the demo' : 'Your 14-day Pro trial has started. Enjoy!');
    } catch (e) {
      const c = e && e.code;
      err.textContent = c === 'trial_used' ? 'This account has already used its free trial.'
        : c === 'already_pro' ? 'You already have Pro.'
        : isNetErr(e) ? "You're offline. Connect to the internet to start your trial."
        : "Couldn't start the trial. Try again.";
    }
    b.disabled = false;
  });
  const payError = (e) => {
    const c = e && e.code;
    return c === 'payments_off' ? "Paid plans aren't open yet." : c === 'already_subscribed' ? 'You already have a subscription. Manage it in Settings.'
      : c === 'already_lifetime' ? 'You already have Pro for life.'
      : c === 'other_account' ? 'This subscription belongs to another Tilly account. Tap Restore purchases to move it to this one.'
      : isNetErr(e) ? "You're offline. Connect to the internet and try again." : "Couldn't open checkout. Check your connection and try again.";
  };
  $('pro-buy').addEventListener('click', async () => {
    if (mode !== 'remote') return;
    const b = $('pro-buy'), err = $('pro-err');
    b.disabled = true; err.textContent = '';
    if (!IAP) {
      try { await stripeCheckout(payPlan); if (!NATIVE) return; } catch (e) { err.textContent = payError(e); }
      b.disabled = false; return;
    }
    let t = null;
    try {
      t = await IAP.purchaseProduct({ productIdentifier: IAP_IDS[STORE][payPlan], planIdentifier: STORE === 'play' ? PLAY_PLANS[payPlan] : undefined, productType: 'subs', quantity: 1, appAccountToken: session.user.id });
    } catch (e) {
      const m = String((e && (e.code || e.message)) || '');
      err.textContent = /cancel/i.test(m) ? '' : /pending|deferred/i.test(m) ? 'Your purchase is waiting for approval. Pro turns on as soon as it goes through.' : "The purchase didn't go through, so you weren't charged.";
    }
    if (t) {
      try { await sendPurchase(t, false); closeSheets(); await refresh(); toast(isPro() ? 'Welcome to Tilly Pro!' : 'Thanks! Pro is turning on.'); }
      catch (e) { err.textContent = e && e.code === 'other_account' ? payError(e) : 'Your purchase went through. Pro turns on as soon as Tilly reaches our server, so keep the app open for a moment or reopen it.'; storeSynced = false; }
    }
    b.disabled = false;
  });
  $('pro-restore').addEventListener('click', async () => {
    const b = $('pro-restore'), err = $('pro-err');
    if (mode !== 'remote') return;
    b.disabled = true; b.textContent = 'Restoring…'; err.textContent = '';
    try {
      const r = await syncStore(true);
      await refresh();
      if (isPro()) { closeSheets(); toast('Your subscription is restored. Welcome back to Pro!'); }
      else err.textContent = r.found ? 'We found your Tilly Pro subscription, but it has ended.'
        : `We didn't find a Tilly Pro subscription on this ${STORE === 'appstore' ? 'Apple Account' : 'Google account'}.`;
    } catch (e) { err.textContent = isNetErr(e) ? "You're offline. Connect to the internet and try again." : "Couldn't restore purchases. Try again."; }
    b.disabled = false; b.textContent = 'Restore purchases';
  });
  $('pro-web').addEventListener('click', async () => {
    const err = $('pro-err'); err.textContent = '';
    try { await stripeCheckout(payPlan); } catch (e) { err.textContent = payError(e); }
  });
  $('pro-invite').addEventListener('click', () => { closeSheets(); openInvite(); });
  $('pro-code-toggle').addEventListener('click', () => { $('pro-code-row').hidden = false; $('pro-code-toggle').hidden = true; $('pro-code').focus(); });
  $('pro-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); redeemCode(); } });
  $('pro-redeem').addEventListener('click', redeemCode);
  async function redeemCode() {
    const code = $('pro-code').value.trim(), err = $('pro-err'), b = $('pro-redeem');
    err.textContent = '';
    if (code.replace(/[^A-Za-z0-9]/g, '').length < 4) { err.textContent = 'Enter the code exactly as you got it.'; return; }
    if (mode !== 'remote') { err.textContent = 'Codes work in your own account.'; return; }
    b.disabled = true;
    try {
      const r = await db().redeemCode(code);
      if (r && r.error) throw { code: r.error };
      closeSheets(); await refresh();
      toast(r.plan === 'lifetime' ? 'Pro is yours for life. Enjoy!' : `Pro is on until ${fmtDay(r.ends)}`);
    } catch (e) {
      const c = e && e.code;
      err.textContent = c === 'bad_code' ? "That code didn't work. Check it and try again." : c === 'expired' ? 'That code has expired.'
        : c === 'used_up' ? 'That code has already been used.' : c === 'already_redeemed' ? "You've already used this code."
        : c === 'already_lifetime' ? 'You already have Pro for life.' : c === 'subscribed' ? 'You have a Pro subscription. You can use codes after it ends.'
        : isNetErr(e) ? "You're offline. Connect to the internet to use a code." : "Couldn't use the code. Try again.";
    }
    b.disabled = false;
  }
  async function openPortal(btn) {
    if (btn) btn.disabled = true;
    try {
      const { url } = await callBilling('portal');
      if (!url) throw {};
      if (NATIVE && Browser) await Browser.open({ url }); else { location.href = url; return; }
    } catch (e) { toast(e && e.code === 'no_subscription' ? "There's no subscription on this account." : "Couldn't open your subscription settings. Try again."); }
    if (btn) btn.disabled = false;
  }
  // Back from Stripe Checkout: Pro turns on once Stripe tells the server, usually within seconds.
  async function afterCheckout() {
    toast('Payment received. Turning on Pro…');
    for (let i = 0; i < 8 && !isPro(); i++) { await new Promise((r) => setTimeout(r, 2500)); await refresh(); }
    toast(isPro() ? 'Welcome to Tilly Pro!' : "Pro can take a minute to turn on. Reopen Tilly if it hasn't yet.");
  }

  // Every month has its own ink: a main color and the one it shifts to, like the ink on banknotes.
  // boot.js holds the same table so the first frame is right. Pro can keep one ink all year (saved on this device).
  const INKS = [[255, 58], [14, 78], [138, 52], [320, 82], [108, 195], [205, 42], [272, 28], [85, 20], [232, 72], [46, 95], [300, 58], [165, 62]];
  const ACCENTS = [['gold', 'A new ink every month'], ['emerald', 'Evergreen', [165, 62]], ['coral', 'Copper', [28, 85]], ['violet', 'Violet', [300, 80]], ['lagoon', 'Lagoon', [205, 45]], ['rose', 'Rose', [0, 80]], ['graphite', 'Platinum', [250, 80, .18]]];
  const curAccent = () => { const a = ls.get('tilly-accent') || 'gold'; return ACCENTS.some((x) => x[0] === a) ? a : 'gold'; };
  const inkFor = (key) => (key && key !== 'all' ? INKS[+key.slice(5, 7) - 1] : [250, 80, .3]);
  // one element (or the page) wears an ink
  const wear = (el, [a, b, k = 1]) => { el.style.setProperty('--h', a); el.style.setProperty('--h2', b); el.style.setProperty('--k', k); return el; };
  let inkNow = '';
  function applyAccent() {
    let a = curAccent();
    if (a !== 'gold' && (mode === 'demo' || loaded) && !isPro()) a = 'gold';
    const root = document.documentElement, picked = ACCENTS.find((x) => x[0] === a)[2];
    if (a === 'gold') root.removeAttribute('data-accent'); else root.setAttribute('data-accent', a);
    // the screens that follow the month picker wear that month's ink; the rest wear today's
    const follows = loaded && month && ['home', 'receipts', 'insights'].includes(tab);
    const ink = picked || inkFor(follows ? month : iso(new Date()).slice(0, 7)), k = ink.join();
    if (k === inkNow) return;
    inkNow = k; wear(root, ink);
    setTimeout(() => { Engrave.tint(); paintBar(); }, reduceMotion ? 0 : 760);
  }

  // ---------- BUDGETS ----------
  // Monthly budgets for everything, a category, or a person. They count the calendar month
  // and start over on the 1st. The overall budget is free; the rest need Pro.
  const thisMonth = () => iso(new Date()).slice(0, 7);
  const daysIn = (key) => new Date(+key.slice(0, 4), +key.slice(5, 7), 0).getDate();
  function spentFor(b, key) {
    const d = allData();
    const ps = d.purchases.filter((p) => p.date.slice(0, 7) === key), ts = d.taxes.filter((t) => t.date.slice(0, 7) === key);
    if (b.scope === 'category') return r2(sum(ps.filter((p) => catInfo(p.category).name === b.target), 'price'));
    if (b.scope === 'profile') return r2(sum(ps.filter((p) => p.profile_id === b.target), 'price') + sum(ts.filter((t) => t.profile_id === b.target), 'tax'));
    return r2(sum(ps, 'price') + sum(ts, 'tax'));
  }
  const budgetLive = (b) => b.scope === 'total' || (isPro() && (b.scope !== 'profile' || allData().profiles.some((p) => p.id === b.target)));
  const mainBudget = () => { const id = scopeId(); return id ? budgets.find((b) => b.scope === 'profile' && b.target === id) : budgets.find((b) => b.scope === 'total'); };
  function budgetState(b, key = thisMonth()) {
    const spent = spentFor(b, key), isNow = key === thisMonth(), n = daysIn(key);
    const day = isNow ? new Date().getDate() : n, frac = day / n;
    const left = r2(b.amount - spent), daysLeft = isNow ? n - day + 1 : 0, used = b.amount > 0 ? spent / b.amount : 0;
    const status = spent > b.amount ? 'over' : isNow && used > frac + 0.1 && used > 0.25 ? 'fast' : used >= 0.8 ? 'close' : 'ok';
    return { spent, left, used, frac, daysLeft, perDay: daysLeft > 0 && left > 0 ? left / daysLeft : 0, status };
  }
  const budgetName = (b) => (b.scope === 'total' ? 'Everything' : b.scope === 'category' ? b.target : (profileById(b.target) || { name: 'A removed profile' }).name);
  const budgetColor = (b) => (b.scope === 'category' ? catInfo(b.target).c : b.scope === 'profile' ? pColor(b.target) : 'var(--accent)');
  const STATUS_TXT = { ok: 'On track', close: 'Getting close', fast: 'Spending fast', over: 'Over budget' };
  const statusColor = (st) => (st === 'over' ? 'var(--bad)' : st === 'fast' || st === 'close' ? 'var(--warn)' : 'var(--good)');
  // average monthly spending for a budget over the last few full months that have receipts
  function monthlyAverage(b, n = 3) {
    const now = new Date(), have = new Set(allData().purchases.map((p) => p.date.slice(0, 7)));
    const keys = []; for (let i = 1; i <= n; i++) keys.push(iso(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
    const ks = keys.filter((k) => have.has(k));
    return ks.length ? ks.reduce((t, k) => t + spentFor(b, k), 0) / ks.length : 0;
  }
  function ring(frac, color, label, sub, size = 'md') {
    const r = 52, c = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac || 0));
    const el = h('div', { class: 'ring ' + size, c: color });
    el.innerHTML = `<svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="${r}" class="ring-track"/><circle cx="60" cy="60" r="${r}" class="ring-fill" stroke-dasharray="${(c * f).toFixed(1)} ${c.toFixed(1)}"/></svg>`;
    el.append(h('div', { class: 'ring-mid' }, h('b', { text: label }), sub ? h('small', { text: sub }) : null));
    return el;
  }
  function budgetBar(b, st) {
    return h('div', { class: 'bbar ' + st.status, c: budgetColor(b), role: 'img', 'aria-label': `${money(st.spent)} of ${money(b.amount)} spent` },
      h('i', { style: { width: Math.min(100, st.used * 100) + '%' } }),
      st.frac < 1 ? h('span', { class: 'pace', style: { left: st.frac * 100 + '%' }, title: "Where you'd be at an even pace" }) : null);
  }
  const allowance = (st) => (st.left > 0 && st.daysLeft ? `About ${money(st.perDay)} a day for the next ${plural(st.daysLeft, 'day')}` : st.status === 'over' ? 'Hold off on extras until the 1st to keep it small.' : 'Budgets start over on the 1st.');
  function totalBudgetCard(b) {
    const st = budgetState(b), key = thisMonth();
    return h('section', { class: 'card bud-hero' },
      ring(st.used, statusColor(st.status), pct(st.spent, b.amount) + '%', 'used', 'lg'),
      h('div', { class: 'bud-lines' },
        h('span', { class: 'bud-status ' + st.status, text: STATUS_TXT[st.status] }),
        h('p', { class: 'bud-big' }, h('b', { class: 'mono', text: money(Math.abs(st.left)) }), st.left >= 0 ? ' left' : ' over'),
        h('p', { class: 'note', text: `${money(st.spent)} of ${money(b.amount)} in ${MONTHS[+key.slice(5) - 1]}` }),
        h('p', { class: 'bud-day', text: allowance(st) }),
        h('button', { class: 'link', text: 'Change amount', onclick: () => openBudgetSheet(b) })));
  }
  function personBudget(id) {
    const p = profileById(id), b = budgets.find((x) => x.scope === 'profile' && x.target === id), pro = isPro();
    const out = [h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: `${p.name}'s budget` }))];
    if (b && budgetLive(b)) out.push(totalBudgetCard(b));
    else if (b) out.push(h('section', { class: 'card teaser' },
      h('div', { class: 'card-head' }, h('div', null, h('h2', { text: `${p.name}'s budget is paused` }), h('p', { class: 'note', text: `${moneyWhole(b.amount)} a month. A budget for each person comes back with Pro.` })), proChip()),
      h('button', { class: 'btn primary', text: 'See Pro', onclick: () => openPaywall('budgets') })));
    else {
      const avg = monthlyAverage({ scope: 'profile', target: id }), sugg = avg >= 20 ? Math.max(10, Math.round((avg * 0.95) / 10) * 10) : 0;
      out.push(h('section', { class: 'card welcome' },
        avatar(p.name, colorVar(p.color), 'xl round solid'),
        h('h2', { text: `Give ${p.name} a budget` }),
        h('p', { text: sugg ? `${p.name} has spent about ${money(avg)} a month lately. A budget of ${moneyWhole(sugg)} would save about ${moneyWhole(avg - sugg)} a month, and Tilly shows what's left each day.` : `Pick an amount for ${p.name} each month. Tilly shows what's left and how much ${p.name} can spend each day.` }),
        h('button', { class: 'btn ' + (pro ? 'primary' : 'ghost'), onclick: () => openBudgetSheet(null, 'profile', id, sugg || null) }, pro ? (sugg ? `Set a ${moneyWhole(sugg)} budget` : 'Set a budget') : 'Try it with Pro', pro ? null : proChip('tiny'))));
    }
    out.push(h('p', { class: 'note center', text: 'Budgets for everyone together and for each category are on the Everyone tab.' }));
    return out;
  }
  function viewBudgets() {
    if (scopeId()) return personBudget(scopeId());
    const total = budgets.find((b) => b.scope === 'total');
    const others = budgets.filter((b) => b.scope !== 'total' && (b.scope !== 'profile' || profileById(b.target)));
    const out = [h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Budgets' }),
      h('button', { class: 'btn primary small', onclick: () => openBudgetSheet(null, total ? 'category' : 'total') }, icon('plus'), 'New'))];
    if (total) out.push(totalBudgetCard(total));
    else {
      const avg = monthlyAverage({ scope: 'total', target: '' }), sugg = avg >= 50 ? Math.max(10, Math.round((avg * 0.95) / 10) * 10) : 0;
      out.push(h('section', { class: 'card welcome' },
        h('span', { class: 'avatar xl round', c: 'var(--accent)' }, icon('target')),
        h('h2', { text: 'Set a monthly budget' }),
        h('p', { text: sugg ? `You've spent about ${money(avg)} a month lately. A budget of ${moneyWhole(sugg)}, 5% less, would save about ${moneyWhole(avg - sugg)} a month, and Tilly shows each day how much you can spend.` : 'Pick an amount for the month. Tilly shows what\'s left and how much you can spend each day to stay on track.' }),
        h('button', { class: 'btn primary', text: sugg ? `Set a ${moneyWhole(sugg)} budget` : 'Set a budget', onclick: () => openBudgetSheet(null, 'total', '', sugg || null) }),
        sugg ? h('button', { class: 'link', text: 'Choose my own amount', onclick: () => openBudgetSheet(null, 'total') }) : null));
    }
    const pro = isPro();
    const row = (b) => {
      const st = budgetState(b);
      return h('button', { class: 'bud-row' + (pro ? '' : ' off'), onclick: () => (pro ? openBudgetSheet(b) : openPaywall('budgets')) },
        b.scope === 'category' ? h('span', { class: 'cat-icon', c: catInfo(b.target).c }, icon(catInfo(b.target).icon)) : avatar(budgetName(b), budgetColor(b), 'round solid'),
        h('span', { class: 'bud-name' }, budgetName(b), h('small', { text: st.left >= 0 ? `${money(st.left)} left` : `${money(-st.left)} over` })),
        h('span', { class: 'bud-amt' }, h('b', { text: money(st.spent) }), h('small', { text: 'of ' + money(b.amount) })),
        budgetBar(b, st));
    };
    if (others.length) {
      const cats = others.filter((b) => b.scope === 'category'), people = others.filter((b) => b.scope === 'profile');
      out.push(h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('div', null, h('h2', { text: 'Categories and people' }), h('p', { class: 'note', text: pro ? 'The line on each bar shows where an even pace would put you today.' : 'These budgets are paused. They come back with Pro.' })), pro ? null : proChip()),
        cats.length ? h('div', { class: 'bud-list' }, cats.map(row)) : null,
        people.length ? h('div', { class: 'bud-list' + (cats.length ? ' sep' : '') }, people.map(row)) : null,
        h('button', { class: 'btn ghost small add-more', onclick: () => openBudgetSheet(null, 'category') }, icon('plus'), 'Add a budget')));
    } else {
      out.push(h('section', { class: 'card teaser' },
        h('div', { class: 'card-head' }, h('div', null, h('h2', { text: 'Budgets for each category and person' }), h('p', { class: 'note', text: 'Give groceries, eating out or each person their own limit, and get a heads-up before any of them goes over.' })), pro ? null : proChip()),
        h('div', { class: 'teaser-chips' }, CATS.slice(0, 5).map((c) => h('span', { class: 'tag', c: c.c, text: c.name }))),
        h('button', { class: 'btn ' + (pro ? 'primary' : 'ghost'), onclick: () => openBudgetSheet(null, 'category') }, pro ? 'Add a category budget' : 'Try it with Pro')));
    }
    return out;
  }
  // how full each live budget is, to warn when a new receipt pushes one past 80% or 100%
  function budgetLevels() { const m = {}; for (const b of budgets) if (budgetLive(b)) m[b.id] = budgetState(b).used; return m; }
  function budgetAlert(before) {
    const after = budgetLevels();
    for (const b of budgets) {
      if (!(b.id in after)) continue;
      const was = before[b.id] || 0, now = after[b.id];
      const what = b.scope === 'total' ? 'your monthly budget' : `the ${budgetName(b)} budget`;
      if (was <= 1 && now > 1) return `Heads up: you're over ${what}.`;
      if (was < 0.8 && now >= 0.8) return `Heads up: you've used ${Math.round(now * 100)}% of ${what}.`;
    }
    return null;
  }

  let bdEditing = null, bdScope = 'total', bdTarget = '';
  function drawBudgetForm() {
    const pro = isPro();
    $('bd-scope').querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.v === bdScope));
      b.disabled = !!bdEditing && b.dataset.v !== bdScope;
      const chip = b.querySelector('.pro-chip'); if (chip) chip.remove();
      if (b.dataset.v !== 'total' && !pro) b.append(proChip('tiny'));
    });
    $('bd-target-row').hidden = bdScope === 'total';
    const taken = new Set(budgets.filter((x) => x.scope === bdScope && (!bdEditing || x.id !== bdEditing.id)).map((x) => x.target));
    if (bdScope === 'category') {
      $('bd-target-label').textContent = 'Which category?';
      $('bd-target').replaceChildren(...CATS.filter((c) => !taken.has(c.name) || c.name === bdTarget).map((c) => h('button', { type: 'button', class: 'chip', c: c.c, disabled: !!bdEditing && c.name !== bdTarget, 'aria-pressed': String(bdTarget === c.name), onclick: () => { bdTarget = c.name; drawBudgetForm(); } }, dot(c.c), c.name)));
    } else if (bdScope === 'profile') {
      $('bd-target-label').textContent = 'Whose budget?';
      $('bd-target').replaceChildren(...profiles.filter((p) => !taken.has(p.id) || p.id === bdTarget).map((p) => h('button', { type: 'button', class: 'chip', c: colorVar(p.color), disabled: !!bdEditing && p.id !== bdTarget, 'aria-pressed': String(bdTarget === p.id), onclick: () => { bdTarget = p.id; drawBudgetForm(); } }, dot(colorVar(p.color)), p.name)));
    }
    $('bd-amount-label').textContent = `Each month (${CUR[cur()].code})`;
    const ready = bdScope === 'total' || bdTarget;
    const avg = ready ? monthlyAverage({ scope: bdScope, target: bdTarget }) : 0;
    $('bd-hint').textContent = !ready ? '' : avg >= 1 ? `Lately you've spent about ${money(avg)} a month on ${bdScope === 'total' ? 'everything' : bdScope === 'category' ? bdTarget.toLowerCase() : (profileById(bdTarget) || {}).name || 'this'}.` : 'Budgets start over on the 1st of each month.';
  }
  function openBudgetSheet(b, scope = 'total', target = '', amount = null) {
    if (!b && scope !== 'total' && !requirePro('budgets')) return;
    if (!b && scope === 'total') b = budgets.find((x) => x.scope === 'total') || null;
    bdEditing = b; bdScope = b ? b.scope : scope; bdTarget = b ? b.target : target;
    $('bd-title').textContent = b ? `${budgetName(b)} budget` : 'New budget';
    $('bd-amount').value = b ? Math.round(inCur(b.amount)) : amount ? Math.round(inCur(amount)) : '';
    $('bd-err').textContent = '';
    const del = $('bd-delete'); del.hidden = !b; del.dataset.armed = ''; del.textContent = 'Delete budget';
    $('bd-save').textContent = b ? 'Save budget' : 'Create budget';
    drawBudgetForm();
    openSheet('sheet-budget');
  }
  $('bd-scope').addEventListener('click', (e) => {
    const btn = e.target.closest('button'); if (!btn || bdEditing) return;
    if (btn.dataset.v !== 'total' && !isPro()) { closeTop(); openPaywall('budgets'); return; }
    if (btn.dataset.v === 'total') { const t = budgets.find((x) => x.scope === 'total'); if (t) { openBudgetSheet(t); return; } }
    bdScope = btn.dataset.v; bdTarget = ''; drawBudgetForm();
  });
  $('bd-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const amt = Number($('bd-amount').value), err = $('bd-err');
    if (bdScope !== 'total' && !bdTarget) { err.textContent = bdScope === 'category' ? 'Pick a category.' : 'Pick a person.'; return; }
    if (!(amt > 0)) { err.textContent = 'Enter a monthly amount.'; return; }
    const same = budgets.find((x) => x.scope === bdScope && x.target === (bdScope === 'total' ? '' : bdTarget));
    $('bd-save').disabled = true;
    try {
      await db().saveBudget({ id: (bdEditing || same || {}).id, scope: bdScope, target: bdScope === 'total' ? '' : bdTarget, amount: toUsd(amt) });
      closeSheets(); toast('Budget saved'); await refresh();
    } catch { err.textContent = "Couldn't save the budget. Try again."; }
    $('bd-save').disabled = false;
  });
  $('bd-delete').addEventListener('click', async () => {
    const del = $('bd-delete'); if (!bdEditing) return;
    if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = 'Tap again to delete this budget'; return; }
    del.disabled = true;
    try { await db().deleteBudget(bdEditing.id); closeSheets(); toast('Budget deleted'); await refresh(); }
    catch { $('bd-err').textContent = "Couldn't delete the budget. Try again."; }
    del.disabled = false;
  });

  // ---------- SAVINGS GOALS ----------
  const GOAL_COLORS = ['green', 'teal', 'blue', 'violet', 'pink', 'orange', 'gold', 'red'];
  const fmtDue = (s) => { const [y, m, d] = s.split('-').map(Number); return `${MON[m - 1]} ${d}${y !== new Date().getFullYear() ? ', ' + y : ''}`; };
  function goalPlan(g) {
    const left = Math.max(0, r2(g.target - g.saved)), done = g.saved >= g.target, today = iso(new Date());
    let perMonth = 0, late = false, months = 0;
    if (g.due && !done) {
      const d = parseIso(g.due), now = new Date();
      late = g.due < today;
      months = Math.max(1, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth() + (d.getDate() >= now.getDate() ? 0 : -1) + 1);
      perMonth = left / months;
    }
    return { left, done, perMonth, months, late, frac: g.target > 0 ? g.saved / g.target : 0 };
  }
  function goalCard(g) {
    const pl = goalPlan(g), c = colorVar(g.color);
    const note = pl.done ? 'Goal reached. Nice work!' : g.due ? (pl.late ? `Was due ${fmtDue(g.due)}. ${money(pl.left)} to go.` : `${money(pl.left)} to go. Save about ${money(pl.perMonth)} a month to make it by ${fmtDue(g.due)}.`) : `${money(pl.left)} to go.`;
    return h('section', { class: 'card goal' + (pl.done ? ' done' : ''), c },
      h('div', { class: 'goal-top' },
        ring(pl.frac, c, pl.done ? '✓' : pct(g.saved, g.target) + '%', null, 'sm'),
        h('div', { class: 'goal-info' }, h('h3', { text: g.name }), h('p', { class: 'goal-amt' }, h('b', { class: 'mono', text: money(g.saved) }), h('span', { text: ' of ' + money(g.target) })), h('p', { class: 'note', text: note }))),
      h('div', { class: 'goal-actions' },
        h('button', { class: 'btn primary small', onclick: () => openMoneySheet(g, 'add') }, icon('plus'), 'Add money'),
        g.saved > 0 ? h('button', { class: 'btn ghost small', text: 'Take out', onclick: () => openMoneySheet(g, 'take') }) : null,
        h('button', { class: 'btn ghost small', text: 'Edit', onclick: () => openGoalSheet(g) })));
  }
  function viewGoals() {
    const out = [h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: 'Savings goals' }),
      h('button', { class: 'btn primary small', onclick: () => openGoalSheet(null) }, icon('plus'), 'New'))];
    if (!goals.length) {
      out.push(h('section', { class: 'card welcome' },
        h('span', { class: 'avatar xl round', c: 'var(--good)' }, icon('piggy')),
        h('h2', { text: 'Save for something' }),
        h('p', { text: 'A trip, a new phone, a rainy-day fund. Set a goal and a date, and Tilly tells you how much to put away each month.' }),
        h('button', { class: 'btn primary', text: 'Create a goal', onclick: () => openGoalSheet(null) })));
      return out;
    }
    out.push(...goals.map(goalCard));
    const open = goals.find((g) => g.saved < g.target), tips = visibleTips(), extra = tips.reduce((t, x) => t + (x.save || 0), 0);
    if (open && extra >= 5) {
      const pl = goalPlan(open), planned = pl.late ? 0 : pl.perMonth || 0, months = Math.max(1, Math.ceil(pl.left / (extra + planned)));
      const how = planned > 0 && pl.months > months
        ? `Adding it to the ${moneyWhole(planned)} a month you need for ${open.name} would get you there in about ${plural(months, 'month')} instead of ${pl.months}.`
        : `Putting it toward ${open.name} each month would get you there in about ${plural(months, 'month')}.`;
      out.push(h('section', { class: 'card save-link' },
        h('span', { class: 'hl-ic', c: 'var(--good)' }, icon('piggy')),
        h('div', null, h('strong', { text: `Put your savings toward ${open.name}` }),
          h('p', { class: 'note', text: `Tilly found about ${moneyWhole(extra)} a month you could save. ${how}` }),
          h('button', { class: 'link', text: 'See ways to save', onclick: () => setTab('save') }))));
    }
    if (!isPro() && goals.length >= FREE_GOALS) out.push(h('p', { class: 'fine', text: 'Free accounts have 1 goal. Pro has no limit.' }));
    return out;
  }
  let goalEditing = null, goalColor = 'green';
  $('goal-colors').append(...GOAL_COLORS.map((c) => h('button', { type: 'button', class: 'swatch', role: 'radio', c: colorVar(c), 'data-color': c, 'aria-label': c, onclick: () => { goalColor = c; drawGoalForm(); } })));
  function drawGoalForm() {
    $('goal-colors').querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-checked', String(s.dataset.color === goalColor)));
    const code = CUR[cur()].code;
    $('goal-target-label').textContent = `Goal amount (${code})`; $('goal-saved-label').textContent = `Saved so far (${code})`;
    const t = Number($('goal-target').value), sv = Number($('goal-saved').value) || 0, due = $('goal-due').value;
    let note = '';
    if (t > sv && /^\d{4}-\d{2}-\d{2}$/.test(due) && due > iso(new Date())) {
      const pl = goalPlan({ target: t, saved: sv, due });
      note = `That's about ${fmtCur(pl.perMonth)} a month.`;
    }
    $('goal-note').textContent = note;
  }
  function openGoalSheet(g) {
    if (!g && !isPro() && goals.length >= FREE_GOALS) { openPaywall('goals'); return; }
    goalEditing = g;
    $('goal-title').textContent = g ? 'Edit goal' : 'New goal';
    $('goal-save').textContent = g ? 'Save goal' : 'Create goal';
    $('goal-name').value = g ? g.name : '';
    $('goal-target').value = g ? Math.round(inCur(g.target)) : '';
    $('goal-saved').value = g ? inCur(g.saved) : '';
    $('goal-due').value = g && g.due ? g.due : '';
    goalColor = g ? g.color : GOAL_COLORS.find((c) => !goals.some((x) => x.color === c)) || 'green';
    $('goal-err').textContent = '';
    const del = $('goal-delete'); del.hidden = !g; del.dataset.armed = ''; del.textContent = 'Delete goal';
    $('goal-suggest').replaceChildren(...(g ? [] : ['Emergency fund', 'Vacation', 'New phone', 'Holiday gifts', 'Car'].filter((n) => !goals.some((x) => x.name.toLowerCase() === n.toLowerCase())).map((n) => h('button', { type: 'button', text: n, onclick: () => { $('goal-name').value = n; $('goal-target').focus(); } }))));
    drawGoalForm();
    openSheet('sheet-goal');
    if (!g) $('goal-name').focus();
  }
  ['goal-target', 'goal-saved', 'goal-due'].forEach((id) => $(id).addEventListener('input', drawGoalForm));
  $('goal-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('goal-name').value.trim(), t = Number($('goal-target').value), sv = Number($('goal-saved').value) || 0, due = $('goal-due').value, err = $('goal-err');
    if (!name) { err.textContent = 'Give the goal a name.'; return; }
    if (!(t > 0)) { err.textContent = 'Enter how much you want to save.'; return; }
    if (sv < 0) { err.textContent = "Saved so far can't be negative."; return; }
    const row = { name, target: toUsd(t), saved: toUsd(sv), due: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null, color: goalColor };
    $('goal-save').disabled = true;
    try {
      if (goalEditing) await db().updateGoal(goalEditing.id, row); else await db().addGoal(row);
      closeSheets(); toast(goalEditing ? 'Goal saved' : `${name} goal created`); await refresh();
    } catch { err.textContent = "Couldn't save the goal. Try again."; }
    $('goal-save').disabled = false;
  });
  $('goal-delete').addEventListener('click', async () => {
    const del = $('goal-delete'); if (!goalEditing) return;
    if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = `Tap again to delete ${goalEditing.name}`; return; }
    del.disabled = true;
    try { await db().deleteGoal(goalEditing.id); closeSheets(); toast('Goal deleted'); await refresh(); }
    catch { $('goal-err').textContent = "Couldn't delete the goal. Try again."; }
    del.disabled = false;
  });
  let moneyGoal = null, moneyDir = 'add';
  function drawMoneyForm() {
    const g = moneyGoal; if (!g) return;
    $('money-dir').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === moneyDir)));
    $('money-title').textContent = moneyDir === 'add' ? `Add to ${g.name}` : `Take out of ${g.name}`;
    $('money-amount-label').textContent = `Amount (${CUR[cur()].code})`;
    const v = Number($('money-amount').value) || 0, next = Math.max(0, inCur(g.saved) + (moneyDir === 'add' ? v : -v));
    $('money-note').textContent = v > 0 ? `${fmtCur(next)} of ${fmtCur(inCur(g.target))} afterwards.` : `${fmtCur(inCur(g.saved))} saved so far.`;
    $('money-save').textContent = moneyDir === 'add' ? 'Add money' : 'Take it out';
  }
  function openMoneySheet(g, dir) {
    moneyGoal = g; moneyDir = dir;
    $('money-amount').value = ''; $('money-err').textContent = '';
    const steps = CUR[cur()].dp === 0 ? [1000, 2500, 5000, 10000] : [10, 25, 50, 100];
    $('money-quick').replaceChildren(...steps.map((n) => h('button', { type: 'button', text: cur() + n.toLocaleString('en-US'), onclick: () => { $('money-amount').value = n; drawMoneyForm(); } })));
    drawMoneyForm();
    openSheet('sheet-money');
    $('money-amount').focus();
  }
  $('money-dir').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { moneyDir = b.dataset.v; drawMoneyForm(); } });
  $('money-amount').addEventListener('input', drawMoneyForm);
  $('money-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const g = moneyGoal, v = Number($('money-amount').value);
    if (!g) return;
    if (!(v > 0)) { $('money-err').textContent = 'Enter an amount.'; return; }
    const saved = Math.max(0, r2(g.saved + (moneyDir === 'add' ? toUsd(v) : -toUsd(v))));
    $('money-save').disabled = true;
    try {
      await db().updateGoal(g.id, { saved });
      closeSheets();
      toast(saved >= g.target && g.saved < g.target ? `You reached ${g.name}!` : moneyDir === 'add' ? `Added to ${g.name}` : `Taken out of ${g.name}`);
      await refresh();
    } catch { $('money-err').textContent = "Couldn't save it. Try again."; }
    $('money-save').disabled = false;
  });

  // ---------- WAYS TO SAVE ----------
  // Looks through recent receipts for habits worth changing. Each estimate is a monthly amount
  // in dollars worked out only from the user's own data. Tips without a clear number get none.
  function priceBook(since) {
    const m = new Map();
    for (const p of purchases) {
      if (p.date < since || isSubCharge(p) || !(p.price > 0) || !p.store || FEE_RE.test(p.item) || !PRICE_CATS.has(catInfo(p.category).name)) continue;
      const k = itemKey(p.item); if (k.length < 3) continue;
      const u = unitOf(p.item); if (!(u.qty > 0)) continue;
      const key = k + '|' + u.unit;
      if (!m.has(key)) m.set(key, { key, name: itemName(p.item), unit: u.unit, rows: [] });
      m.get(key).rows.push({ date: p.date, store: p.store, unitPrice: p.price / u.qty, qty: u.qty, price: p.price, item: p.item });
    }
    for (const o of m.values()) o.rows.sort((a, b) => a.date.localeCompare(b.date));
    return m;
  }
  const tipsKey = () => 'tilly-hidden-tips-' + (userId() || mode);
  const hiddenTips = () => new Set(readJSON(tipsKey(), []));
  function hideTip(id) { const s = hiddenTips(); s.add(id); writeJSON(tipsKey(), [...s]); toast('Tip hidden'); render(); }
  function savingsTips() {
    const today = iso(new Date()), now = new Date(), key = thisMonth();
    const since90 = addDays(today, -89), since180 = addDays(today, -179);
    const recent = purchases.filter((p) => p.date >= since90 && p.date <= today);
    if (!recent.length) return [];
    const first = recent.reduce((m, p) => (p.date < m ? p.date : m), today);
    const span = Math.max(30, Math.round((parseIso(today) - parseIso(first)) / 864e5) + 1);
    const monthly = (v) => (v * 30.4) / span;
    const spanTxt = span >= 85 ? 'the last 3 months' : `the last ${plural(span, 'day')}`;
    const tips = [], add = (t) => tips.push({ save: 0, pro: false, ...t });
    const live = subscriptions.filter((s) => s.active && profileById(s.profile_id));

    // 1. fees and bags
    const fees = recent.filter((p) => p.price > 0 && FEE_RE.test(p.item) && !isSubCharge(p)), feeSum = sum(fees, 'price');
    if (feeSum >= 1) add({ id: 'fees', icon: 'tag', c: 'var(--c-misc)', title: 'Skip the fees', save: monthly(feeSum),
      body: `You paid ${money(feeSum)} in bag, delivery and service fees over ${spanTxt} (${plural(fees.length, 'charge')}). Bringing your own bags and picking orders up yourself avoids most of them.` });

    // 2. subscriptions
    if (live.length) {
      const mo = live.reduce((t, s) => t + perMonth(s), 0), small = live.slice().sort((a, b) => perMonth(a) - perMonth(b))[0];
      add({ id: 'subs-review', icon: 'repeat', c: 'var(--c-bills)', save: perMonth(small),
        title: live.length > 1 ? `Check your ${live.length} subscriptions` : `Check ${live[0].name}`,
        body: live.length > 1
          ? `Together they cost ${money(mo)} a month, or ${money(mo * 12)} a year. Cancel any you haven't used in the past month. Even the smallest, ${small.name}, is ${money(perMonth(small))} a month.`
          : `It costs ${money(mo)} a month, or ${money(mo * 12)} a year. If you don't use it every week, pausing it saves that much.`,
        action: ['Review subscriptions', () => { planSeg = 'subs'; setTab('plan'); }] });
      const monthlySubs = live.filter((s) => s.cadence === 'monthly' && s.amount >= 4);
      if (monthlySubs.length) {
        const m = monthlySubs.reduce((t, s) => t + s.amount, 0);
        add({ id: 'subs-yearly', icon: 'calendar', c: 'var(--c-bills)', title: 'Pay yearly where you can', save: (m * 2) / 12,
          body: `Many services charge about two months less when you pay for a year up front. If ${listNames(monthlySubs.map((s) => s.name))} ${monthlySubs.length === 1 ? 'offers' : 'offer'} a yearly plan, switching saves around ${money(m * 2)} a year.` });
      }
    }

    // 3. categories running higher than usual (month so far vs. the same days in recent months)
    const dayN = now.getDate(), early = dayN < 10;
    const cmpKey = early ? iso(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7) : key;
    const upTo = early ? 31 : dayN;
    const haveMonths = new Set(purchases.map((p) => p.date.slice(0, 7)));
    const base = [1, 2, 3].map((i) => iso(new Date(+cmpKey.slice(0, 4), +cmpKey.slice(5, 7) - 1 - i, 1)).slice(0, 7)).filter((k) => haveMonths.has(k));
    if (base.length >= 2) {
      const highs = [];
      for (const c of CATS) {
        if (c.name === 'Home & repairs' || c.name === 'Bills') continue; // one-off and fixed costs aren't habits
        const its = (k) => purchases.filter((p) => p.date.slice(0, 7) === k && +p.date.slice(8, 10) <= upTo && catInfo(p.category).name === c.name && !isSubCharge(p));
        const usual = base.reduce((t, k) => t + sum(its(k), 'price'), 0) / base.length;
        const cur_ = its(cmpKey), got = sum(cur_, 'price'), biggest = cur_.reduce((m, p) => Math.max(m, p.price), 0);
        if (usual >= 10 && got > usual * 1.25 && got - usual >= 15 && biggest < got * 0.6) highs.push({ c, usual, got });
      }
      highs.sort((a, b) => (b.got - b.usual) - (a.got - a.usual));
      for (const x of highs.slice(0, 2)) {
        const have = budgets.find((b) => b.scope === 'category' && b.target === x.c.name);
        add({ id: `high-${x.c.name}-${cmpKey}`, icon: x.c.icon, c: x.c.c, title: `${x.c.name} is running high`, save: x.got - x.usual,
          body: early
            ? `You spent ${money(x.got)} on ${x.c.name.toLowerCase()} last month, against your usual ${money(x.usual)}. Getting back to normal saves about ${money(x.got - x.usual)} a month.`
            : `So far this month you've spent ${money(x.got)} on ${x.c.name.toLowerCase()}, against about ${money(x.usual)} by this point in a usual month.`,
          action: have ? ['See budget', () => { planSeg = 'budgets'; setTab('plan'); }] : ['Set a budget', () => openBudgetSheet(null, 'category', x.c.name, Math.round(x.usual / 5) * 5 || null)] });
      }
    }

    // 4. eating out
    const visits = new Map();
    for (const p of recent) if (catInfo(p.category).name === 'Food & dining' && !isSubCharge(p) && p.price > 0) { const k = p.date + '|' + (p.store || ''); visits.set(k, (visits.get(k) || 0) + p.price); }
    const vAvg = visits.size ? [...visits.values()].reduce((a, b) => a + b, 0) / visits.size : 0, perMo = monthly(visits.size);
    if (perMo >= 2.5 && vAvg >= 5) add({ id: 'dining', icon: 'fork', c: 'var(--c-dining)', title: 'Eat out a little less', save: 2 * vAvg,
      body: `You eat or drink out about ${Math.round(perMo)} times a month, at around ${money(vAvg)} a visit. Skipping two of those a month saves about ${money(2 * vAvg)}.` });

    // 5. no budget yet
    if (!budgets.some((b) => b.scope === 'total')) {
      const avg = monthlyAverage({ scope: 'total', target: '' });
      if (avg >= 50) {
        const sugg = Math.max(10, Math.round((avg * 0.95) / 10) * 10);
        add({ id: 'budget', icon: 'target', c: 'var(--accent)', title: 'Give yourself a budget', save: avg - sugg,
          body: `You've spent about ${money(avg)} a month lately. A budget of ${moneyWhole(sugg)}, 5% less, shows you each day how much you can spend and stay on track.`,
          action: ['Set budget', () => openBudgetSheet(null, 'total', '', sugg)] });
      }
    }

    // 6. on pace to go over the budget
    const tb = budgets.find((b) => b.scope === 'total');
    if (tb) {
      const st = budgetState(tb), proj = st.spent / Math.max(st.frac, 1 / 31);
      if (st.status === 'over' || (dayN >= 5 && st.frac < 1 && proj > tb.amount * 1.05)) add({ id: `pace-${key}`, icon: 'alert', c: 'var(--bad)',
        title: st.status === 'over' ? "You're over budget this month" : "You're on pace to go over budget",
        body: st.status === 'over' ? `You've spent ${money(st.spent)} against a ${money(tb.amount)} budget. Holding off on extras until the 1st keeps the overage small.`
          : `At this pace you'll spend about ${money(proj)} this month, ${money(proj - tb.amount)} over budget. Keeping to ${money(st.perDay)} a day gets you back on track.`,
        action: ['See budget', () => { planSeg = 'budgets'; setTab('plan'); }] });
    }

    // 7. lots of quick grocery runs
    const trips = new Map();
    for (const p of purchases) if (p.date >= addDays(today, -29) && p.date <= today && catInfo(p.category).name === 'Groceries' && !isSubCharge(p)) { const k = p.date + '|' + p.store; trips.set(k, (trips.get(k) || 0) + p.price); }
    const small = [...trips.values()].filter((v) => v < 15);
    if (small.length >= 4) add({ id: `trips-${key}`, icon: 'cart', c: 'var(--c-groceries)', title: 'Fewer quick grocery runs',
      body: `You made ${small.length} grocery stops under ${money(15)} in the last 30 days, ${money(small.reduce((a, b) => a + b, 0))} in all. One planned shop a week, with a list, means fewer extra stops and fewer extras in the cart.` });

    // ---- Pro: the same item for less at another store ----
    const book = priceBook(since180), swaps = [];
    for (const it of book.values()) {
      const stores = groupBy(it.rows, 'store');
      if (stores.size < 2) continue;
      const meds = [...stores].map(([store, rows]) => ({ store, med: median(rows.slice(-5).map((r) => r.unitPrice)), qty: rows.filter((r) => r.date >= since90).reduce((t, r) => t + r.qty, 0) }));
      const cheap = meds.reduce((a, b) => (b.med < a.med ? b : a));
      let save = 0, worst = null;
      for (const m of meds) if (m !== cheap && m.med > cheap.med * 1.08 && m.med - cheap.med >= 0.1) { save += (m.med - cheap.med) * monthly(m.qty); if (!worst || m.med > worst.med) worst = m; }
      if (worst && save >= 0.25) swaps.push({ ...it, cheap, worst, save });
    }
    swaps.sort((a, b) => b.save - a.save);
    if (swaps.length) {
      const top = swaps.slice(0, 3);
      add({ id: 'swap-' + top.map((x) => x.key).join('+'), pro: true, icon: 'store', c: 'var(--good)', save: top.reduce((t, x) => t + x.save, 0),
        title: top.length > 1 ? 'Buy these where they cost less' : `Buy ${top[0].name.toLowerCase()} at ${top[0].cheap.store}`,
        body: 'You buy these at more than one store, and one store is cheaper:',
        list: top.map((x) => `${x.name}: ${unitMoney(x.cheap.med, x.unit)} at ${x.cheap.store}, ${unitMoney(x.worst.med, x.unit)} at ${x.worst.store}`),
        foot: 'Sizes and brands can differ, so check the label.',
        action: ['Open price tracker', () => openPriceList()] });
    }
    // ---- Pro: prices that went up ----
    const rises = [];
    for (const it of book.values()) for (const [store, rows] of groupBy(it.rows, 'store')) {
      if (rows.length < 2) continue;
      const a = rows[0], b = rows[rows.length - 1];
      if (b.date > a.date && b.unitPrice > a.unitPrice * 1.08 && b.unitPrice - a.unitPrice >= 0.1) rises.push({ ...it, store, from: a.unitPrice, to: b.unitPrice, since: a.date, up: b.unitPrice / a.unitPrice - 1 });
    }
    rises.sort((x, y) => y.up - x.up);
    if (rises.length) add({ id: `rises-${key}`, pro: true, icon: 'trend', c: 'var(--bad)', title: rises.length > 1 ? 'Prices that went up' : `${rises[0].name} went up`,
      body: 'These now cost more than when you first bought them here. Worth checking another store or brand:',
      list: rises.slice(0, 3).map((x) => `${x.name} at ${x.store}: ${unitMoney(x.from, x.unit)} to ${unitMoney(x.to, x.unit)}, up ${Math.round(x.up * 100)}% since ${fmtDate(x.since)}`) });
    // ---- Pro: unplanned buys ----
    const wants = purchases.filter((p) => p.date >= addDays(today, -29) && p.date <= today && ['Shopping', 'Miscellaneous'].includes(catInfo(p.category).name) && p.price >= 20 && !isSubCharge(p));
    if (wants.length >= 2) add({ id: `wants-${key}`, pro: true, icon: 'bag', c: 'var(--c-shopping)', title: 'Try a 48-hour pause',
      body: `You bought ${wants.length} non-essentials over ${money(20)} in the last 30 days, ${money(sum(wants, 'price'))} in all. Waiting two days before buying things you didn't plan on makes it easier to skip the ones you don't really need.` });

    return tips.sort((a, b) => (b.save || 0) - (a.save || 0));
  }
  let tipsAll = false, storesAll = false;
  // tips the user can see: not hidden, and Pro tips only with Pro
  const visibleTips = () => { const hid = hiddenTips(), pro = isPro(); return savingsTips().filter((t) => !hid.has(t.id) && (pro || !t.pro)); };
  function tipEl(t) {
    return h('li', { class: 'tip tip-one', c: t.c },
      h('button', { type: 'button', class: 'tip-row', 'aria-haspopup': 'dialog', onclick: () => openTip(t) },
        h('span', { class: 'hl-ic' }, icon(t.icon)),
        h('span', { class: 'tip-title', text: t.title }),
        t.save >= 1 ? h('span', { class: 'tip-save', text: `~${moneyWhole(t.save)}/mo` }) : null,
        h('span', { class: 'tip-chev', 'aria-hidden': 'true' }, icon('chev'))));
  }
  function openTip(t) {
    openDetail(t.title,
      t.save >= 1 ? h('p', { class: 'detail-save' }, 'Could save about ', h('b', { class: 'mono', text: moneyWhole(t.save) }), ' a month') : null,
      h('p', { class: 'detail-text', text: t.body }),
      t.list ? h('ul', { class: 'tip-list' }, t.list.map((x) => h('li', { text: x }))) : null,
      t.foot ? h('p', { class: 'tip-foot', text: t.foot }) : null,
      h('div', { class: 'detail-actions' },
        t.action ? h('button', { class: 'btn primary', text: t.action[0], onclick: () => { closeSheets(); t.action[1](); } }) : null,
        h('button', { class: 'btn ghost', text: 'Hide this tip', 'aria-label': `Hide the tip "${t.title}"`, onclick: () => { closeSheets(); hideTip(t.id); } })));
  }
  function savingsCard() {
    const all = savingsTips(), hid = hiddenTips(), pro = isPro();
    const shown = all.filter((t) => !hid.has(t.id) && (pro || !t.pro));
    const locked = pro ? [] : all.filter((t) => t.pro && !hid.has(t.id));
    const hiddenN = all.filter((t) => hid.has(t.id)).length;
    const total = shown.reduce((t, x) => t + (x.save || 0), 0), lockedTotal = locked.reduce((t, x) => t + (x.save || 0), 0);
    const el = h('section', { class: 'card save-card' },
      h('div', { class: 'save-hero' },
        total >= 1 ? h('p', { class: 'save-num' }, 'About ', h('b', { class: 'mono', text: moneyWhole(total) }), ' a month') : h('p', { class: 'save-num small', text: shown.length ? 'Habits worth a look' : 'Nothing to cut right now' }),
        total >= 1 || shown.length
          ? h('p', { class: 'note with-info' }, total >= 1 ? `About ${moneyWhole(total * 12)} a year. Tap a tip to see how.` : 'Tap a tip to see how.', infoBtn('Based on your receipts from the last 3 months. Savings are estimates, not promises.', 'How savings are worked out'))
          : h('p', { class: 'note', text: 'Tilly checks your last 3 months of receipts for fees, pricey stores and categories running high. Keep adding receipts and tips will show up here.' })));
    if (shown.length) {
      el.append(h('ul', { class: 'tips' }, (tipsAll ? shown : shown.slice(0, 3)).map((t) => tipEl(t))));
      if (shown.length > 3) el.append(h('button', { class: 'link more-link', text: tipsAll ? 'Show fewer' : `Show ${plural(shown.length - 3, 'more way')}`, onclick: () => { tipsAll = !tipsAll; render(); } }));
    }
    if (locked.length) el.append(h('div', { class: 'tip-lock' },
      h('span', { class: 'lock-ic' }, icon('lock')),
      h('div', null, h('strong', { text: `Pro found ${plural(locked.length, 'more way')} to save` }), h('span', { text: lockedTotal >= 1 ? `About ${moneyWhole(lockedTotal)} a month more, from things like cheaper stores for what you buy often.` : 'Like price rises on things you buy often.' })),
      h('button', { class: 'btn primary small', text: 'Unlock', onclick: () => openPaywall('save') })));
    if (hiddenN) el.append(showHiddenTips
      ? h('div', null, h('ul', { class: 'tips hidden-tips' }, all.filter((t) => hid.has(t.id)).map((t) => h('li', { class: 'tip muted' }, h('span', { class: 'hl-ic', c: t.c }, icon(t.icon)), h('div', { class: 'tip-main' }, h('strong', { text: t.title }), h('div', { class: 'tip-actions' }, h('button', { class: 'link', text: 'Show again', onclick: () => { const s = hiddenTips(); s.delete(t.id); writeJSON(tipsKey(), [...s]); render(); } })))))),
        h('button', { class: 'link muted', text: 'Done', onclick: () => { showHiddenTips = false; render(); } }))
      : h('button', { class: 'link muted', text: `${plural(hiddenN, 'hidden tip')}`, onclick: () => { showHiddenTips = true; render(); } }));
    return el;
  }
  // ---------- PRICE TRACKER (Pro) ----------
  let priceQuery = '', priceAll = false;
  function priceItems() {
    return [...priceBook(addDays(iso(new Date()), -364)).values()].filter((o) => o.rows.length >= 2)
      .sort((a, b) => b.rows.length - a.rows.length || b.rows[b.rows.length - 1].date.localeCompare(a.rows[a.rows.length - 1].date));
  }
  function priceRow(o, pro) {
    const last = o.rows[o.rows.length - 1], low = o.rows.reduce((a, b) => (b.unitPrice < a.unitPrice ? b : a));
    // change since the last time at the same store, so different stores aren't mixed up
    const same = o.rows.filter((r) => r.store === last.store), prev = same.length >= 2 ? same[same.length - 2] : null, d = prev ? last.unitPrice - prev.unitPrice : 0;
    return h('button', { class: 'price-row', onclick: () => (pro ? openItem(o) : openPaywall('prices')) },
      h('span', { class: 'pr-name' }, o.name, h('small', { text: low === last || low.unitPrice === last.unitPrice ? `Last at ${last.store}, the lowest you've paid` : `Last at ${last.store} · lowest ${unitMoney(low.unitPrice, o.unit)} at ${low.store}` })),
      h('span', { class: 'pr-price' }, h('b', { class: 'mono', text: unitMoney(last.unitPrice, o.unit) }),
        Math.abs(d) >= 0.01 ? h('small', { class: 'chg ' + (d > 0 ? 'up' : 'down') }, icon(d > 0 ? 'up' : 'down'), money(Math.abs(d))) : h('small', { text: `Bought ${o.rows.length} times` })));
  }
  function priceTrackerCard() {
    const items = priceItems();
    if (!items.length) return null;
    const pro = isPro();
    const head = h('div', { class: 'card-head' }, h('div', null, h('h2', { class: 'with-info' }, 'Price tracker', infoBtn(`${plural(items.length, 'item')} you've bought more than once in the last year. Prices are per item, or per pound when the receipt shows a weight.`, 'About the price tracker'))), pro ? null : proChip());
    if (!pro) return h('section', { class: 'card' }, head,
      h('div', { class: 'price-list locked', 'aria-hidden': 'true' }, items.slice(0, 3).map((o) => priceRow(o, false))),
      h('div', { class: 'lock-over' }, h('p', { text: 'See every price you paid, where each item is cheapest, and what went up.' }), h('button', { class: 'btn primary small', onclick: () => openPaywall('prices') }, icon('lock'), 'Unlock the price tracker')));
    const box = h('div', { class: 'price-list', id: 'price-list' });
    const draw = () => {
      const q = priceQuery.toLowerCase(), list = items.filter((o) => !q || o.name.toLowerCase().includes(q));
      box.replaceChildren(...(list.length ? list.slice(0, priceAll || q ? 60 : 6).map((o) => priceRow(o, true)) : [h('p', { class: 'empty', text: 'No items match.' })]));
      more.hidden = priceAll || !!q || list.length <= 6;
    };
    const search = h('input', { class: 'input search', type: 'search', placeholder: 'Search items', 'aria-label': 'Search the price tracker', value: priceQuery });
    search.addEventListener('input', () => { priceQuery = search.value.trim(); draw(); });
    const more = h('button', { class: 'link', text: `Show all ${items.length}`, onclick: () => { priceAll = true; draw(); } });
    draw();
    return h('section', { class: 'card', id: 'price-card' }, head, items.length > 6 ? h('div', { class: 'tools', style: { marginBottom: '8px' } }, search) : null, box, more);
  }
  function openPriceList() {
    if (!requirePro('prices')) return;
    priceAll = true; setTab('stores');
    requestAnimationFrame(() => { const c = $('price-card'); if (c) c.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); });
  }
  function openItem(o) {
    const stores = [...groupBy(o.rows, 'store')].map(([store, rows]) => ({ store, n: rows.length, med: median(rows.map((r) => r.unitPrice)), last: rows[rows.length - 1] })).sort((a, b) => a.med - b.med);
    const max = Math.max(...o.rows.map((r) => r.unitPrice)), body = $('item-body');
    $('item-title').textContent = o.name;
    body.replaceChildren(
      h('p', { class: 'note', text: o.unit === 'lb' ? 'Prices per pound, worked out from the weight on each receipt.' : 'Prices per item, worked out from the quantity on each receipt.' }),
      h('div', { class: 'item-stores' }, stores.map((s, i) => h('div', { class: 'item-store' + (i === 0 && stores.length > 1 ? ' best' : '') },
        h('span', null, h('b', { text: s.store }), h('small', { text: `${plural(s.n, 'purchase')} · last ${fmtDate(s.last.date)}` })),
        h('span', { class: 'mono', text: unitMoney(s.med, o.unit) }),
        i === 0 && stores.length > 1 ? h('em', { text: 'Cheapest' }) : null))),
      h('h3', { class: 'item-h', text: 'Every purchase' }),
      h('div', { class: 'item-hist' }, o.rows.slice().reverse().map((r) => h('div', { class: 'ih-row' },
        h('span', { class: 'ih-d', text: fmtDate(r.date) }),
        h('span', { class: 'ih-s' }, r.store, h('small', { text: r.item })),
        h('span', { class: 'ih-bar' }, h('i', { style: { width: Math.max(4, (r.unitPrice / max) * 100) + '%' } })),
        h('span', { class: 'mono ih-p', text: unitMoney(r.unitPrice, o.unit) })))));
    openSheet('sheet-item');
  }

  // ---------- MONTHLY REPORT (Pro) ----------
  function printReport() {
    if (!requirePro('report')) return;
    if (NATIVE) { toast('Open Tilly on the web to save a report as a PDF.'); return; }
    const key = month && month !== 'all' ? month : thisMonth();
    const ps = purchases.filter((p) => p.date.slice(0, 7) === key), ts = taxes.filter((t) => t.date.slice(0, 7) === key);
    const items = sum(ps, 'price'), tax = sum(ts, 'tax');
    const table = (head, rows) => h('table', null, h('thead', null, h('tr', null, head.map((x, i) => h('th', { class: i ? 'n' : '', text: x })))), h('tbody', null, rows.map((r) => h('tr', null, r.map((x, i) => h('td', { class: i ? 'n' : '', text: x }))))));
    const byP = profiles.map((p) => { const i = sum(ps.filter((x) => x.profile_id === p.id), 'price'), t = sum(ts.filter((x) => x.profile_id === p.id), 'tax'); return [p.name, money(i), money(t), money(r2(i + t))]; }).filter((r) => r[3] !== money(0));
    const byC = CATS.map((c) => ({ c, t: sum(ps.filter((p) => catInfo(p.category).name === c.name), 'price') })).filter((x) => x.t !== 0).sort((a, b) => b.t - a.t).map((x) => [x.c.name, money(x.t), pct(x.t, items) + '%']);
    const st = new Map(); for (const p of ps) st.set(p.store || 'No store', (st.get(p.store || 'No store') || 0) + p.price);
    const byS = [...st].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => [k, money(v)]);
    const sections = [
      h('header', null, h('div', { class: 'rp-brand', text: 'Tilly' }), h('h1', { text: `${fmtMonth(key)} spending report` }), h('p', { text: `Made ${fmtDay(new Date())} · amounts in ${CUR[cur()].code}` })),
      h('div', { class: 'rp-kpis' }, [['Total with tax', money(r2(items + tax))], ['Items', money(items)], ['Tax', money(tax)], ['Receipts', String(buildSlips(ps, ts).length)]].map(([a, b]) => h('div', null, h('small', { text: a }), h('b', { text: b })))),
      h('h2', { text: 'By person' }), table(['Profile', 'Items', 'Tax', 'Total'], byP),
      h('h2', { text: 'By category' }), table(['Category', 'Spent', 'Share'], byC),
      h('h2', { text: 'Top stores' }), table(['Store', 'Spent'], byS),
    ];
    if (key === thisMonth()) {
      const live = budgets.filter(budgetLive);
      if (live.length) sections.push(h('h2', { text: 'Budgets' }), table(['Budget', 'Spent', 'Budget', 'Left'], live.map((b) => { const s = budgetState(b); return [budgetName(b), money(s.spent), money(b.amount), money(s.left)]; })));
      const tips = visibleTips().slice(0, 5);
      if (tips.length) sections.push(h('h2', { text: 'Ways to save' }), h('ul', null, tips.map((t) => h('li', null, h('b', { text: t.title }), t.save >= 1 ? ` (about ${moneyWhole(t.save)} a month). ` : '. ', t.body, t.list ? ' ' + t.list.join('; ') + '.' : ''))));
    }
    if (subscriptions.some((s) => s.active)) sections.push(h('h2', { text: 'Subscriptions' }), table(['Name', 'Price', 'Every'], subscriptions.filter((s) => s.active).map((s) => [s.name, money(s.amount), s.cadence.replace('ly', '').replace('dai', 'day')])));
    sections.push(h('footer', { text: 'Made with Tilly. Totals come from the receipts you added and may not include everything you spent.' }));
    $('report').replaceChildren(...sections);
    setTimeout(() => window.print(), 50);
  }

  // ---------- PLAN (budgets, goals, subscriptions) ----------
  function viewPlan() {
    const shared = planSeg === 'goals' && scopeId() ? h('p', { class: 'note shared-note' }, icon('profiles'), 'Savings goals are shared by everyone, so they look the same on every tab.') : null;
    const [head, ...rest] = planSeg === 'goals' ? viewGoals() : planSeg === 'subs' ? viewSubs() : viewBudgets();
    return [head, subNav('plan'), shared, ...rest];
  }

  // ---------- SETTINGS ----------
  async function callAccount(action, extra, withAuth) {
    const headers = { 'content-type': 'application/json' };
    if (withAuth) headers.authorization = 'Bearer ' + session.access_token;
    const res = await fetch(ACCOUNT_FN, { method: 'POST', headers, body: JSON.stringify({ action, ...extra }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw { code: d.error || 'server_error' };
    return d;
  }
  const setPref = (k, v) => { prefs[k] = v; ls.set('tilly-' + k, v); };
  const setRow = (label, sub, control) => h('div', { class: 'set-row' }, h('div', { class: 'set-label' }, label, sub ? h('small', { text: sub }) : null), control);
  const setRowI = (label, info, control, status) => h('div', { class: 'set-row' },
    h('div', { class: 'set-label' }, h('span', { class: 'with-info' }, label, info ? infoBtn(info, `About ${typeof label === 'string' ? label : (label.textContent || 'this setting')}`) : null), status ? h('small', { text: status }) : null), control);
  const segPick = (label, options, value, onPick) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([k, text]) => h('button', { 'aria-pressed': String(value === k), text, onclick: () => onPick(k) })));
  // a button that needs a second tap before it does something that can't be undone
  function armButton(cls, label, armedLabel, fn) {
    const b = h('button', { class: cls, text: label });
    b.addEventListener('click', async () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = armedLabel; setTimeout(() => { if (b.isConnected && !b.disabled) { b.dataset.armed = ''; b.textContent = label; } }, 5000); return; }
      b.disabled = true;
      try { await fn(); } catch { toast("That didn't work. Check your connection and try again."); }
      if (b.isConnected) { b.disabled = false; b.dataset.armed = ''; b.textContent = label; }
    });
    return b;
  }
  function exportCsv() {
    const safe = (v) => { const t = String(v == null ? '' : v); return /^[=+\-@]/.test(t) ? "'" + t : t; };
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const name = (id) => (profileById(id) || {}).name || '';
    const conv = cur() !== '$', dp = CUR[cur()].dp, code = CUR[cur()].code;
    const amt = (v) => conv ? [v.toFixed(2), (v * rate()).toFixed(dp)] : [v.toFixed(2)];
    const rows = [['Date', 'Profile', 'Store', 'Item', 'Category', 'Amount (USD)', ...(conv ? [`Amount (${code})`] : [])]];
    for (const p of purchases.slice().sort((x, y) => x.date.localeCompare(y.date))) rows.push([p.date, safe(name(p.profile_id)), safe(p.store), safe(p.item), catInfo(p.category).name, ...amt(p.price)]);
    for (const t of taxes.slice().sort((x, y) => x.date.localeCompare(y.date))) rows.push([t.date, safe(name(t.profile_id)), safe(t.store), 'Sales tax', 'Tax', ...amt(t.tax)]);
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv' }));
    const a = h('a', { href: url, download: `tilly-export-${iso(new Date())}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported ${plural(rows.length - 1, 'row')}`);
  }
  function showCode(code, note) {
    $('code-value').textContent = code;
    $('code-note').textContent = note || 'This code is the only way to get back in if you forget your password. Write it down or save it in your password manager. It is shown only once.';
    $('code-copy').textContent = 'Copy code';
    $('sheet-code').hidden = false; $('code-done').focus();
  }
  $('code-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('code-value').textContent); $('code-copy').textContent = 'Copied'; }
    catch { const r = document.createRange(); r.selectNodeContents($('code-value')); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); $('code-copy').textContent = 'Selected. Copy it now'; }
  });
  $('code-done').addEventListener('click', () => { $('sheet-code').hidden = true; $('code-value').textContent = ''; setTimeout(maybeWelcome, 0); });

  function download(name, type, text) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  function exportJson() {
    const data = { app: 'Tilly', version: APP_VERSION, exported_at: new Date().toISOString(), note: 'All amounts are in US dollars.', profiles, purchases, taxes, subscriptions, budgets, goals };
    download(`tilly-backup-${iso(new Date())}.json`, 'application/json', JSON.stringify(data, null, 2));
    toast('Backup downloaded');
  }
  function proCard() {
    const pro = isPro();
    if (mode === 'demo') return h('section', { class: 'card pro-card' + (pro ? ' on' : '') },
      h('div', { class: 'pro-card-top' }, h('span', { class: 'pro-mark' }, icon('star')), h('div', null, h('h2', { text: 'Tilly Pro' }), h('p', { class: 'note', text: 'The demo can show Tilly with or without Pro.' })), proChip()),
      setRow('Preview as', pro ? 'Every Pro feature is on.' : 'Pro features show what you would unlock.', segPick('Preview as', [['free', 'Free'], ['pro', 'Pro']], pro ? 'pro' : 'free', (k) => { demoPro = k === 'pro'; applyAccent(); render(); })));
    const e = ent || {}, actions = [];
    const paid = paidLive(e), base = baseLive(e), bonus = bonusLive(e);
    const viaInvites = bonus && e.bonus_until && (!base || new Date(e.bonus_until) > new Date(e.current_period_end || 0)) ? ` Then free months from invites until ${fmtDay(e.bonus_until)}.` : '';
    let title, sub;
    if (!pro) {
      title = 'Free plan';
      sub = e.trial_used ? 'Your free Pro has ended. Everything you added is still here.' : IAP ? 'Every Pro feature: price tracking, cheaper stores, budgets for everything and more.' : 'Try every Pro feature free for 14 days. No card needed.';
      actions.push(h('button', { class: 'btn primary small', onclick: () => openPaywall() }, icon('star'), e.trial_used || IAP ? 'See Pro' : 'Try Pro free'));
    } else if (paid) {
      const by = { stripe: '', apple: ' through the App Store', google: ' through Google Play' }[e.source];
      title = `Pro · ${e.plan === 'month' ? 'monthly' : 'yearly'}`;
      sub = e.status === 'past_due' ? (e.source === 'stripe' ? "Your last payment didn't go through. Update your card to keep Pro." : `Your last payment didn't go through. Update your payment method${by} to keep Pro.`)
        : e.cancel_at_period_end ? `Cancelled. Pro stays on until ${fmtDay(e.current_period_end)}.` : `Renews ${fmtDay(e.current_period_end)}${by}.`;
      if (e.source === 'stripe') actions.push(h('button', { class: 'btn ghost small', text: 'Manage subscription', onclick: (ev) => openPortal(ev.currentTarget) }));
      else if (IAP && (e.source === 'apple') === (STORE === 'appstore')) actions.push(h('button', { class: 'btn ghost small', text: 'Manage subscription', onclick: manageStore }));
      else sub += e.source === 'apple' ? ' Manage it in Settings on your iPhone or iPad.' : ' Manage it in Google Play on your Android phone.';
    } else if (base && e.source === 'trial') {
      title = `Pro trial · ${plural(daysUntil(e.current_period_end), 'day')} left`;
      sub = `Ends ${fmtDay(e.current_period_end)}. It never charges you.` + viaInvites;
      actions.push(h('button', { class: 'btn primary small', text: 'Keep Pro', onclick: () => openPaywall() }));
    } else if (base && !e.current_period_end) { title = 'Pro for life'; sub = 'Every Pro feature, for good. Thank you!'; }
    else if (base) { title = 'Pro'; sub = `On until ${fmtDay(e.current_period_end)}.` + viaInvites; }
    else {
      title = 'Pro · free from invites';
      sub = `On until ${fmtDay(e.bonus_until)}. Invite more friends to add more months.`;
      actions.push(h('button', { class: 'btn primary small', text: 'Keep Pro', onclick: () => openPaywall() }));
    }
    const showCode = !IAP && (!pro || (base && e.source === 'trial') || (!base && bonus));
    const codeBtn = h('button', { class: 'link', text: 'Have a code?', onclick: () => { openPaywall(); $('pro-code-row').hidden = false; $('pro-code-toggle').hidden = true; $('pro-code').focus(); } });
    return h('section', { class: 'card pro-card' + (pro ? ' on' : '') },
      h('div', { class: 'pro-card-top' }, h('span', { class: 'pro-mark' }, icon('star')), h('div', null, h('h2', { text: title }), h('p', { class: 'note', text: sub })), proChip()),
      actions.length || showCode ? h('div', { class: 'pro-card-actions' }, ...actions, showCode ? codeBtn : null) : null);
  }

  // ---------- INVITES ----------
  // Give a month, get a month: a friend who joins with your link gets a month of Pro right away;
  // you get a month once they've added 3 receipts (up to 12). The server keeps score (sp_referrals).
  const REF_KEY = 'tilly-ref';
  const inviteLink = (code) => `${WEB_URL}?ref=${code}`;
  let refInfo = null, refErr = false, refLoading = false, refLoadedAt = 0;
  async function loadReferrals(force) {
    if (mode !== 'remote' || !session || session.offlineOnly || refLoading) return refInfo;
    if (!force && refInfo && Date.now() - refLoadedAt < 60e3) return refInfo;
    refLoading = true;
    try {
      const d = await db().referralStatus();
      if (d && !d.error) { refInfo = d; refErr = false; refLoadedAt = Date.now(); }
    } catch { refErr = true; }
    refLoading = false;
    if (tab === 'settings' && !document.querySelector('.invite-card input:focus')) render();
    return refInfo;
  }
  async function shareInvite() {
    if (mode === 'demo') { toast('Create a free account to get your own invite link'); return; }
    if (!refInfo) return;
    const url = inviteLink(refInfo.code);
    const text = 'I keep track of our receipts with Tilly and it finds ways to save. Join with my link and we both get a month of Tilly Pro free.';
    try {
      if (NATIVE && Share) { await Share.share({ title: 'Join me on Tilly', text, url, dialogTitle: 'Invite a friend' }); return; }
      if (navigator.share) { await navigator.share({ title: 'Join me on Tilly', text, url }); return; }
    } catch (e) { if (/cancel|abort/i.test(String((e && (e.name + ' ' + e.message)) || ''))) return; }
    copyInvite();
  }
  async function copyInvite() {
    if (mode === 'demo') { toast('Create a free account to get your own invite link'); return; }
    if (!refInfo) return;
    try { await navigator.clipboard.writeText(inviteLink(refInfo.code)); toast('Invite link copied'); }
    catch { toast("Couldn't copy. Press and hold the link to copy it."); }
  }
  const CLAIM_ERRORS = {
    bad_code: "That code didn't work. Check it and try again.", own_code: "That's your own code. Share it with friends instead.",
    already_claimed: "You've already used an invite.", too_late: 'Invite codes work for accounts in their first two weeks.',
    mutual: 'You invited this friend, so their code works for other people.', busy: 'That invite has been used a lot today. Try again tomorrow.',
  };
  async function claimInvite(code, quiet) {
    const r = await db().claimReferral(code);
    if (r && r.ok) {
      await refresh(); loadReferrals(true);
      toast(r.banked ? "Your free month is saved. It starts if your paid plan ends." : "You've got a month of Tilly Pro free. Enjoy!");
      return null;
    }
    const err = (r && r.error) || 'bad_code';
    if (!quiet) return CLAIM_ERRORS[err] || "Couldn't use the code. Try again.";
    return err;
  }
  // a code saved from an invite link: used right after the new account signs in
  let claimingRef = false;
  async function claimPendingInvite() {
    const c = ls.get(REF_KEY);
    if (!c || mode !== 'remote' || !session || session.offlineOnly || claimingRef) return;
    claimingRef = true;
    try {
      const err = await claimInvite(c, true);
      if (err !== 'busy') ls.del(REF_KEY);
      if (err === 'too_late') toast('Invite links are for new accounts, so this one didn’t add Pro.');
    } catch {}
    claimingRef = false;
  }
  function openInvite() {
    setTab('pro');
    loadReferrals();
    requestAnimationFrame(() => { const el = document.querySelector('.invite-card'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  }
  const DEMO_REF = { code: 'DEMO24K', joined: 3, waiting: 1, rewarded: 2, max_rewards: 12, reward_days: 30, needs_receipts: 3, banked_days: 0, can_claim: false };
  function inviteCard() {
    const r = mode === 'demo' ? DEMO_REF : refInfo;
    const head = h('div', { class: 'invite-top' },
      h('span', { class: 'invite-mark', 'aria-hidden': 'true' }, icon('gift')),
      h('div', null, h('h2', { class: 'with-info' }, 'Give a month, get a month', infoBtn(`When a friend joins with your link and adds ${(r && r.needs_receipts) || 3} receipts, you both get a month of Pro free. You can earn up to ${(r && r.max_rewards) || 12} months.`, 'How invites work')),
        h('p', { class: 'note', text: 'Invite a friend and you both get Pro free for a month.' })));
    if (!r) {
      if (mode === 'remote' && !refLoading && !refErr) loadReferrals();
      return h('section', { class: 'card invite-card' }, head, h('p', { class: 'note', text: refErr || (session && session.offlineOnly) ? 'Connect to the internet to see your invite link.' : 'Getting your invite link…' }));
    }
    const link = inviteLink(r.code);
    const stat = (n, label) => h('div', { class: 'inv-stat' }, h('b', { class: 'num', text: String(n) }), h('span', { text: label }));
    const earned = r.rewarded || 0;
    const parts = [head,
      h('div', { class: 'invite-link' }, h('div', { class: 'il-main' }, h('span', { class: 'il-label', text: 'Your invite code' }), h('b', { class: 'il-code', text: r.code, title: link })),
        h('button', { class: 'btn ghost small', text: 'Copy link', onclick: copyInvite })),
      h('button', { class: 'btn primary', onclick: shareInvite }, icon('share'), 'Share your invite'),
      h('div', { class: 'inv-stats' }, stat(r.joined || 0, (r.joined || 0) === 1 ? 'friend joined' : 'friends joined'), stat(r.waiting || 0, 'adding receipts'), stat(earned, earned === 1 ? 'month earned' : 'months earned')),
    ];
    if (r.banked_days > 0) parts.push(h('p', { class: 'note', text: `${plural(r.banked_days, 'free day')} saved for later. They start if your paid plan ends.` }));
    if (earned >= (r.max_rewards || 12)) parts.push(h('p', { class: 'note', text: "You've earned every free month there is. Thanks for spreading the word!" }));
    if (r.can_claim && !IAP && mode === 'remote') {
      const input = h('input', { class: 'input mono', placeholder: 'Friend’s code', maxlength: 12, autocapitalize: 'characters', autocomplete: 'off', spellcheck: false, 'aria-label': "Friend's invite code" });
      const status = h('p', { class: 'status err', 'aria-live': 'polite' });
      const use = h('button', { class: 'btn ghost small', text: 'Use code' });
      use.addEventListener('click', async () => {
        const c = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (c.length < 5) { status.textContent = 'Enter the code exactly as you got it.'; return; }
        use.disabled = true; status.textContent = '';
        try { const msg = await claimInvite(c, false); if (msg) status.textContent = msg; }
        catch (e) { status.textContent = isNetErr(e) ? "You're offline. Connect to the internet and try again." : "Couldn't use the code. Try again."; }
        use.disabled = false;
      });
      input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); use.click(); } });
      parts.push(h('div', { class: 'invite-claim' }, h('p', { class: 'step-label', text: 'Joined because a friend invited you?' }), h('div', { class: 'code-redeem' }, input, use), status));
    }
    return h('section', { class: 'card invite-card' }, ...parts);
  }

  // ---------- FAMILY SHARING ----------
  // Everyone in a family signs in with their own account and sees the same profiles, receipts, budgets, goals and
  // subscriptions. The data lives under the family owner's account and the database rules follow the family,
  // so the rest of the app doesn't need to know. Up to 6 people; the owner can remove people or make a new code.
  const FAM_KEY = 'tilly-family-code'; // a code from a ?family= link, kept until the person has signed in
  let fam = null, famErr = false, famLoading = false, famLoadedAt = 0, famMode = 'join';
  const famCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{5})(.+)$/, '$1-$2');
  const famLink = (c) => `${WEB_URL}?family=${String(c || '').replace(/[^A-Z0-9]/gi, '')}`;
  const famSeenKey = () => 'tilly-family-seen-' + userId();
  const DEMO_FAM = { in_family: true, owner: true, name: 'The Parkers', code: 'DEMOFAMILY', max: 6, members: [
    { id: 'd1', email: 'you@example.com', role: 'owner', me: true, joined_at: '2026-10-02T12:00:00Z' },
    { id: 'd2', email: 'maya@example.com', role: 'member', me: false, joined_at: '2026-10-05T12:00:00Z' },
    { id: 'd3', email: 'jordan@example.com', role: 'member', me: false, joined_at: '2026-11-12T12:00:00Z' }] };
  const FAM_ERRORS = {
    bad_code: "That code didn't work. Check it with your family and try again.",
    too_many_tries: 'Too many wrong codes. Wait an hour and try again.',
    family_full: 'That family already has 6 people.',
    in_family: "You're already in a family. Leave it first, in Settings.",
    mfa_required: 'Finish 2-step sign-in first.',
    not_owner: 'Only the person who made the family can do that.',
    owner: "You made this family, so you can't leave it. You can stop sharing instead.",
    not_member: "That person isn't in your family anymore.",
    bad_name: 'Give your family a name.',
    not_signed_in: 'Sign in again and try once more.',
  };
  const famDemo = () => { toast('Create a free account to share Tilly with your family'); };
  function rememberMembers(f) { if (f && f.in_family) ls.set(famSeenKey(), f.members.map((m) => m.id).join(',')); else ls.del(famSeenKey()); }
  let famPromise = null;
  function loadFamily(force) {
    if (mode !== 'remote' || !session || session.offlineOnly) return Promise.resolve(fam);
    if (famPromise) return famPromise; // one request at a time; everyone waits for the same answer
    if (!force && fam && Date.now() - famLoadedAt < 60e3) return Promise.resolve(fam);
    famLoading = true;
    famPromise = (async () => {
      try {
        const d = await db().family('status');
        if (d && !d.error) {
          // say when someone new has joined since this device last looked
          const seen = (ls.get(famSeenKey()) || '').split(',').filter(Boolean);
          const fresh = d.in_family && seen.length ? d.members.filter((m) => !m.me && !seen.includes(m.id)) : [];
          fam = d; famErr = false; famLoadedAt = Date.now(); rememberMembers(d);
          if (fresh.length) toast(fresh.length === 1 ? `${fresh[0].email} joined your family` : `${fresh.length} people joined your family`);
        } else famErr = true;
      } catch { famErr = true; }
      famLoading = false; famPromise = null;
      if (tab === 'settings' && !$('app').hidden && !document.querySelector('.family-card :focus')) render();
      return fam;
    })();
    return famPromise;
  }
  async function familyChanged() { month = null; filterProfile = 'all'; heroShown = null; await refresh(); }
  async function famDo(action, args) {
    if (mode === 'demo') { famDemo(); return null; }
    const d = await db().family(action, args);
    if (d && d.error) { toast(FAM_ERRORS[d.error] || "That didn't work. Try again."); return null; }
    fam = d; famLoadedAt = Date.now(); rememberMembers(d);
    return d;
  }
  function familyCard() {
    const f = mode === 'demo' ? DEMO_FAM : fam;
    const head = (title, note, info) => h('div', { class: 'invite-top' },
      h('span', { class: 'invite-mark fam-mark', 'aria-hidden': 'true' }, icon('family')),
      h('div', null, h('h2', { class: info ? 'with-info' : null }, title, info ? infoBtn(info, 'How family sharing works') : null), h('p', { class: 'note', text: note })));
    const famInfo = 'Everyone in a family sees and adds to the same profiles, receipts, budgets and goals, each signed in with their own account. Changes show up for everyone right away. A family can have up to 6 people.';
    if (!f) {
      if (mode === 'remote' && !famLoading && !famErr) loadFamily();
      return h('section', { class: 'card family-card' }, head('Family sharing', 'Share one set of profiles and receipts with your family.'),
        h('p', { class: 'note', text: famErr || (session && session.offlineOnly) ? 'Connect to the internet to see your family.' : 'Checking your family…' }));
    }
    if (!f.in_family) {
      return h('section', { class: 'card family-card' },
        head('Family sharing', 'Share your profiles and receipts with your family.', famInfo),
        h('div', { class: 'fam-actions' },
          h('button', { class: 'btn primary', onclick: () => openFamilySheet('create') }, icon('plus'), 'Create a family'),
          h('button', { class: 'btn ghost', onclick: () => openFamilySheet('join') }, 'Join with a code')));
    }
    const owner = !!f.owner, n = f.members.length, max = f.max || 6;
    const members = h('ul', { class: 'fam-members' }, f.members.map((m) => h('li', { class: 'fam-member' },
      h('span', { class: 'fam-av', 'aria-hidden': 'true', text: (m.email || '?')[0].toUpperCase() }),
      h('div', { class: 'fam-who' }, h('b', { text: m.me ? 'You' : m.email }),
        h('small', { text: m.role === 'owner' ? 'Made this family' : `Joined ${fmtDay(m.joined_at)}` })),
      owner && !m.me ? armButton('btn ghost small', 'Remove', 'Tap again', async () => {
        const d = await famDo('remove', { p_user: m.id }); if (d) { toast(`${m.email} left the family`); render(); }
      }) : null)));
    const parts = [
      head(f.name, owner ? 'You made this family.' : 'You share this family’s receipts.', famInfo),
      h('div', { class: 'invite-link' },
        h('div', { class: 'il-main' }, h('span', { class: 'il-label', text: 'Family code' }), h('b', { class: 'il-code', text: famCode(f.code) })),
        h('button', { class: 'btn ghost small', onclick: () => copyFamily(f) }, 'Copy')),
      n < max ? h('button', { class: 'btn primary', onclick: () => shareFamily(f) }, icon('share'), 'Invite family') : h('p', { class: 'note', text: `This family is full: ${max} people is the most.` }),
      h('p', { class: 'step-label fam-count', text: `${n} of ${max} people` }),
      members,
    ];
    const own = f.own && (f.own.receipts || f.own.profiles) ? f.own : null;
    if (!owner && own) parts.push(h('p', { class: 'note', text: `Your own ${[own.receipts ? plural(own.receipts, 'receipt') : null, own.profiles ? plural(own.profiles, 'profile') : null].filter(Boolean).join(' and ')} from before you joined are kept in your account. They come back if you leave.` }));
    const foot = owner
      ? [h('button', { class: 'link', text: 'Rename', onclick: () => openFamilySheet('rename') }),
        armButton('link', 'Make a new code', 'Tap again: the old code stops working', async () => { const d = await famDo('new_code'); if (d) { toast('New family code made. The old one no longer works.'); render(); } }),
        armButton('danger-link', 'Stop sharing', n > 1 ? 'Tap again: everyone else leaves' : 'Tap again to stop', async () => { const d = await famDo('stop'); if (d) { toast('Family sharing is off. Your receipts stay with you.'); await familyChanged(); } })]
      : [armButton('danger-link', 'Leave family', 'Tap again to leave', async () => { const d = await famDo('leave'); if (d) { toast(`You left ${f.name}`); await familyChanged(); } })];
    parts.push(h('div', { class: 'fam-foot' }, ...foot));
    return h('section', { class: 'card family-card' }, ...parts);
  }
  async function shareFamily(f) {
    if (mode === 'demo') { famDemo(); return; }
    const c = famCode(f.code), url = famLink(f.code);
    const text = `Join our family on Tilly so we all see the same receipts. Make an account, then go to Settings, Family sharing, Join with a code, and type ${c}.`;
    try {
      if (NATIVE && Share) { await Share.share({ title: 'Join our family on Tilly', text, url, dialogTitle: 'Invite your family' }); return; }
      if (navigator.share) { await navigator.share({ title: 'Join our family on Tilly', text, url }); return; }
    } catch (e) { if (/cancel|abort/i.test(String((e && (e.name + ' ' + e.message)) || ''))) return; }
    copyFamily(f);
  }
  async function copyFamily(f) {
    if (mode === 'demo') { famDemo(); return; }
    try { await navigator.clipboard.writeText(famCode(f.code)); toast('Family code copied'); }
    catch { toast("Couldn't copy. Press and hold the code to copy it."); }
  }
  async function openFamilySheet(m, preset) {
    if (mode === 'demo') { famDemo(); return; }
    if (mode !== 'remote' || (session && session.offlineOnly) || !navigator.onLine) { toast('Connect to the internet first'); return; }
    if (!fam) await loadFamily(true);
    famMode = m;
    const join = m === 'join', create = m === 'create';
    $('fam-title').textContent = join ? 'Join a family' : create ? 'Create a family' : 'Rename your family';
    $('fam-intro').textContent = join ? 'Ask someone in the family for the code. It’s in their Settings, under Family sharing.'
      : create ? 'Give your family a name. Then you’ll get a code to send to everyone.' : '';
    $('fam-intro').hidden = !join && !create;
    $('fam-code-field').hidden = !join; $('fam-name-field').hidden = join;
    $('fam-code').value = preset ? famCode(preset) : '';
    $('fam-name').value = m === 'rename' && fam ? fam.name : '';
    const own = (fam && !fam.in_family && fam.own) || { profiles: profiles.length, receipts: new Set(purchases.map((p) => p.receipt || p.date + p.store)).size };
    const bring = join && (own.profiles > 0 || own.receipts > 0);
    $('fam-bring-row').hidden = !bring; $('fam-bring').checked = true;
    if (bring) $('fam-bring-label').textContent = `Add my ${[own.receipts ? plural(own.receipts, 'receipt') : null, own.profiles ? plural(own.profiles, 'profile') : null].filter(Boolean).join(' and ')} to the family`;
    $('fam-err').textContent = '';
    $('fam-submit').textContent = join ? 'Join family' : create ? 'Create family' : 'Save';
    openSheet('sheet-family');
    setTimeout(() => (join && !preset ? $('fam-code') : join ? $('fam-submit') : $('fam-name')).focus(), 60);
  }
  $('fam-code').addEventListener('input', (e) => {
    const t = e.target, raw = t.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    const v = raw.length > 5 ? raw.slice(0, 5) + '-' + raw.slice(5) : raw;
    if (v !== t.value) t.value = v;
  });
  $('fam-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('fam-err'), btn = $('fam-submit');
    err.textContent = '';
    let action, args;
    if (famMode === 'join') {
      const c = $('fam-code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length !== 10) { err.textContent = 'The family code has 10 letters and numbers.'; return; }
      action = 'join'; args = { p_code: c, p_bring: !$('fam-bring-row').hidden && $('fam-bring').checked };
    } else {
      const n = $('fam-name').value.trim();
      if (famMode === 'rename' && !n) { err.textContent = 'Give your family a name.'; return; }
      action = famMode === 'create' ? 'create' : 'rename'; args = { p_name: n || null };
    }
    btn.disabled = true;
    try {
      const d = await db().family(action, args);
      if (d && d.error) throw { code: d.error };
      fam = d; famLoadedAt = Date.now(); rememberMembers(d); ls.del(FAM_KEY);
      closeSheets();
      if (action === 'join') { toast(`You joined ${d.name}`); await familyChanged(); setTab('home'); }
      else { toast(action === 'create' ? 'Family made. Now send everyone the code.' : 'Family renamed'); render(); }
    } catch (x) {
      err.textContent = FAM_ERRORS[x && x.code] || (isNetErr(x) ? "You're offline. Connect to the internet and try again." : "That didn't work. Try again.");
    }
    btn.disabled = false;
  });
  $('wel-family').addEventListener('click', () => { $('sheet-welcome').hidden = true; openFamilySheet('join'); });
  // a ?family= link: offer to join once signed in
  async function pendingFamily() {
    const c = ls.get(FAM_KEY);
    if (!c || mode !== 'remote' || openSheetEls().length || !$('tour').hidden) return false;
    const f = await loadFamily(true);
    if (!f || f.error) return false;
    ls.del(FAM_KEY);
    if (f.in_family || openSheetEls().length || !$('tour').hidden) return false;
    openFamilySheet('join', c);
    return true;
  }

  // ---------- 2-STEP SIGN-IN ----------
  // A code from an authenticator app on top of the password (Supabase MFA with TOTP). Once it's on, the database
  // refuses the account's data until the session has done the second step, so the app asks right after the password.
  let mfaInfo = null, mfaLoading = false, mfaMode = 'setup', mfaFactor = null, mfaAfter = null;
  async function loadMfa(force) {
    if (mode !== 'remote' || !sb || !session || session.offlineOnly || mfaLoading) return mfaInfo;
    if (mfaInfo && !force) return mfaInfo;
    mfaLoading = true;
    try {
      const { data, error } = await sb.auth.mfa.listFactors();
      if (error) throw error;
      const f = ((data && data.totp) || []).find((x) => x.status === 'verified');
      mfaInfo = { on: !!f, factor: f || null };
    } catch { mfaInfo = { error: true }; }
    mfaLoading = false;
    if (tab === 'settings' && !$('app').hidden) render();
    return mfaInfo;
  }
  async function needsSecondStep() {
    if (!sb) return false;
    try {
      const { data } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      return !!data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
    } catch { return false; }
  }
  function openMfa(m, after) {
    mfaMode = m; mfaAfter = after || null;
    const setup = m === 'setup';
    $('mfa-title').textContent = setup ? 'Turn on 2-step sign-in' : 'Enter your sign-in code';
    $('mfa-setup').hidden = !setup; $('mfa-ask').hidden = setup; $('mfa-lost').hidden = setup;
    $('mfa-open').hidden = !(NATIVE || IS_IOS || IS_ANDROID);
    $('mfa-submit').textContent = setup ? 'Turn on' : 'Continue';
    $('mfa-code').value = ''; $('mfa-err').textContent = '';
    openSheet('sheet-mfa');
    setTimeout(() => $(setup ? 'mfa-x' : 'mfa-code').focus(), 60);
  }
  async function startMfaSetup() {
    if (mode === 'demo') { toast('Create a free account to turn on 2-step sign-in'); return; }
    if (mode !== 'remote' || !sb) return;
    try {
      // clear away a setup that was started and never finished
      const { data: lf } = await sb.auth.mfa.listFactors();
      for (const f of (lf && lf.all) || []) if (f.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: f.id }).catch(() => {});
      const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'Tilly' });
      if (error) throw error;
      mfaFactor = data.id;
      $('mfa-qr').src = data.totp.qr_code;
      $('mfa-secret').textContent = data.totp.secret.replace(/(.{4})/g, '$1 ').trim();
      $('mfa-open').href = data.totp.uri;
      openMfa('setup');
    } catch (e) { toast(isNetErr(e) ? "You're offline. Connect to the internet and try again." : "Couldn't start 2-step sign-in. Try again."); }
  }
  async function mfaOff() {
    const f = mfaInfo && mfaInfo.factor;
    if (!f) return;
    const { error } = await sb.auth.mfa.unenroll({ factorId: f.id });
    if (error) throw error;
    try { const { data } = await sb.auth.refreshSession(); if (data && data.session) session = data.session; } catch {}
    mfaInfo = null; await loadMfa(true);
    toast('2-step sign-in is off');
  }
  $('mfa-code').addEventListener('input', (e) => {
    const v = e.target.value.replace(/\D/g, '').slice(0, 6);
    if (v !== e.target.value) e.target.value = v;
    if (v.length === 6 && mfaMode === 'challenge' && !$('mfa-submit').disabled) $('mfa-form').requestSubmit();
  });
  $('mfa-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = $('mfa-code').value.replace(/\D/g, ''), err = $('mfa-err'), btn = $('mfa-submit');
    if (code.length !== 6) { err.textContent = 'Type the 6-digit code from your authenticator app.'; return; }
    btn.disabled = true; err.textContent = '';
    try {
      let factorId = mfaFactor;
      if (mfaMode === 'challenge') {
        const { data } = await sb.auth.mfa.listFactors();
        const f = ((data && data.totp) || []).find((x) => x.status === 'verified');
        if (!f) throw { code: 'no_factor' };
        factorId = f.id;
      }
      const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
      const { data: sd } = await sb.auth.getSession();
      if (sd && sd.session) session = sd.session;
      $('sheet-mfa').hidden = true;
      if (mfaMode === 'setup') { mfaFactor = null; mfaInfo = null; loadMfa(true); toast('2-step sign-in is on'); }
      const after = mfaAfter; mfaAfter = null;
      if (after) after();
    } catch (x) {
      const m = String((x && (x.message || x.code)) || '');
      err.textContent = isNetErr(x) ? "You're offline. Connect to the internet and try again."
        : /invalid|code|expired|verif/i.test(m) ? "That code didn't work. Make sure your phone's clock is right, then try the newest code." : "Couldn't check the code. Try again.";
      $('mfa-code').select();
    }
    btn.disabled = false;
  });
  $('mfa-x').addEventListener('click', async () => {
    $('sheet-mfa').hidden = true;
    if (mfaMode === 'setup') { if (mfaFactor) sb.auth.mfa.unenroll({ factorId: mfaFactor }).catch(() => {}); mfaFactor = null; return; }
    // no code, no way in: back to the sign-in screen
    mfaAfter = null;
    try { await sb.auth.signOut({ scope: 'local' }); } catch {}
    session = null; mode = null; showAuth('in');
  });
  $('mfa-lost').addEventListener('click', async () => {
    $('sheet-mfa').hidden = true; mfaAfter = null;
    const email = (session && session.user && session.user.email) || '';
    try { await sb.auth.signOut({ scope: 'local' }); } catch {}
    session = null; mode = null; showAuth('in');
    // the recovery code sets a new password and turns 2-step sign-in off
    $('email').value = email; resetMode = 'code'; drawResetMode();
    $('reset-email').value = email; $('reset-code').value = ''; $('reset-pass').value = '';
    openSheet('sheet-reset'); $('reset-code').focus();
  });
  $('mfa-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('mfa-secret').textContent.replace(/\s/g, '')); toast('Key copied'); }
    catch { toast("Couldn't copy. Type the key in by hand."); }
  });
  async function signOutEverywhere() {
    await flush();
    if (pendingCount > 0) { toast(`${plural(pendingCount, 'change')} hasn't synced yet. Go online first, then try again.`); return; }
    const { error } = await sb.auth.signOut({ scope: 'global' });
    if (error && !isNetErr(error)) throw error;
    await leaveDevice(false);
    session = null; mode = null; drawOffline(); showAuth('in'); toast('Signed out on every device');
  }

  // ---------- TILLY COACH ----------
  // Answers come from an open AI model, run by Groq, through the coach function when it's switched on and the person is signed in.
  // Otherwise (the demo, offline, or before the coach is set up) they come from the guide below.
  const COACH_ACTIONS = {
    add_receipt: ['Add a receipt', () => openAdd()], receipts: ['Open receipts', () => setTab('receipts')],
    budgets: ['Open budgets', () => setTab('budgets')], goals: ['Open goals', () => setTab('goals')],
    subscriptions: ['Open subscriptions', () => setTab('subs')], insights: ['Open insights', () => setTab('spending')],
    invite: ['Invite friends', () => openInvite()], pro: ['See Tilly Pro', () => openPaywall()],
    profiles: ['Open profiles', () => setTab('profiles')], settings: ['Open settings', () => setTab('prefs')],
    family: ['Open family sharing', () => setTab('family')], account: ['Open your account', () => setTab('account')], data: ['Open your data', () => setTab('data')],
    prefs: ['Open preferences', () => setTab('prefs')], save: ['See ways to save', () => setTab('save')], stores: ['Open stores and prices', () => setTab('stores')],
    tour: ['Take the tour', () => startTour()], support: ['Contact support', () => openSupport()],
    returns: ['Open returns & warranties', () => setTab('returns')], badges: ['Open streaks & badges', () => setTab('badges')],
    review: ['Watch your year in review', () => openReview('year', String(new Date().getFullYear()))],
    get_app: ['Get the app', () => openGetApp()], my_pro: ['Open Pro & invites', () => setTab('pro')], privacy: ['Read the Privacy Policy', () => openDoc('privacy')],
  };
  // [words that point to the answer, answer, screen to offer]. More specific questions come first: ties go to the earlier one.
  const COACH_GUIDE = [
    [['family', 'families', 'share', 'sharing', 'shared', 'same data', 'same receipts', 'see my receipts', 'join', 'family code', 'other account', 'another account', 'own account', 'her phone', 'his phone', 'their phone'], 'In Settings, under Family sharing, tap Create a family and send everyone the code. They make their own Tilly account and tap Join with a code. Then you all see and add to the same profiles, receipts, budgets and goals, up to 6 people.', 'family'],
    [['cancel', 'refund', 'unsubscribe', 'stop paying', 'end my plan'], 'To cancel Tilly Pro on the website, go to Settings > Pro & invites > Manage subscription. If you subscribed in the App Store, cancel in iPhone Settings > your name > Subscriptions, and for Google Play, under Payments & subscriptions in the Play Store. Pro stays on until the end of the period you paid for.', 'my_pro'],
    [['restore', 'new phone', 'reinstall', 'lost pro', 'other device', 'switch phones', 'pro is gone', 'missing pro'], 'Pro belongs to your Tilly account, so just sign in on the new device. If you subscribed in the App Store or Google Play while signed in to a different Tilly account, open the Pro screen and tap Restore purchases.', 'pro'],
    [['delete account', 'delete my account', 'close account', 'close my account', 'remove my account', 'erase everything'], 'Settings > Account > Delete account removes your account and everything in it for good. It stops a subscription you pay for on the website, but cancel an App Store or Google Play subscription in the store first.', 'account'],
    [['password', 'forgot', 'reset', 'recovery', 'locked out', 'sign in', 'log in', 'login', 'can t sign'], 'On the sign-in screen, tap Forgot password and use the recovery code you saved when you signed up. You can make a new recovery code or change your password in Settings > Account.', 'account'],
    [['invite', 'refer', 'referral', 'friend', 'free month', 'invite code', 'invite link', 'give a month'], 'Share your invite link from Settings > Pro & invites. A friend who joins with it gets a month of Pro free right away, and once they\'ve added 3 receipts you get a month free too, up to 12 months. If you\'re paying, your free months wait until your plan ends.', 'invite'],
    [['apple pay', 'google pay', 'credit card', 'debit card', 'card', 'payment method', 'pay', 'checkout', 'paypal'], 'On the website and the Android app from our site, checkout takes Apple Pay, Google Pay or any credit or debit card. In the iPhone app you pay through the App Store, and in the Google Play app through Google Play.', 'pro'],
    [['currency', 'euro', 'pound', 'rupee', 'yen', 'dollar', 'exchange rate', 'convert'], 'Pick your currency in Settings > Preferences. Tilly converts amounts to it using current exchange rates.', 'prefs'],
    [['export', 'csv', 'json', 'backup', 'back up', 'download my data', 'pdf', 'report', 'print', 'spreadsheet', 'excel'], 'Settings > Your data lets you download everything as a spreadsheet (CSV) or a full backup (JSON). Pro adds a one-page monthly report you can save as a PDF on the website, from Insights > Months & tax or Settings > Your data.', 'data'],
    [['price tracker', 'tracker', 'unit price', 'per pound', 'per item', 'cheapest', 'compare prices', 'price went up', 'price'], 'The price tracker (Pro) follows what you pay for things you buy often, per item or per pound, and shows which store is cheapest. Open it from Insights > Stores & prices.', 'stores'],
    [['menu', 'sidebar', 'side bar', 'where is everything', 'all the pages', 'all pages', 'find a page', 'find a setting', 'navigate', 'get around'], 'Tap the menu button at the top left (on a computer, the menu is always on the left). Home, Receipts and Returns & warranties open right away. Plan, Insights and Settings each open a menu of their own with their pages, and Menu at the top takes you back.', 'tour'],
    [['tour', 'tutorial', 'walkthrough', 'getting started', 'new here', 'show me around', 'how does tilly work', 'how does this work', 'learn'], 'Take the one-minute tour for a quick look around: it shows where everything is. You can start it any time from Settings > Help & support.', 'tour'],
    [['android', 'iphone', 'ipad', 'install', 'download the app', 'download', 'home screen', 'app store', 'google play', 'play store', 'apk', 'phone app'], 'On Android, download the app from Settings > Help & support > Get the app on the website. On iPhone and iPad, open Tilly in Safari, tap Share, then Add to Home Screen. On a computer, use Install in the Chrome or Edge address bar.', 'get_app'],
    [['offline', 'internet', 'sync', 'another device', 'other devices', 'phone and computer', 'computer', 'no connection'], 'Tilly works offline. Anything you add waits on your device and syncs when you\'re back online. Sign in on any device and your receipts are there.', null],
    [['private', 'privacy', 'sell my data', 'ads', 'tracking', 'who can see', 'uploaded'], 'Your account only ever sees its own data. Receipt photos are read on your device and never uploaded, and Tilly has no ads and doesn\'t sell or track anything. The Privacy Policy, in Settings > Help & support, has the details.', 'privacy'],
    [['return', 'return by', 'return window', 'return date', 'warranty', 'guarantee', 'exchange', 'take it back', 'bring it back'], 'Open a receipt and tap Details to set a return-by date (14, 30 or 90 days, or pick a date) and a warranty (1, 2 or 3 years). Returns & warranties in the menu lists them all, soonest first, and the phone app can remind you 3 days and 1 day before a return window closes. If a receipt prints its return policy, Tilly fills in the date when you scan it.', 'returns'],
    [['split', 'split a receipt', 'split the bill', 'shared receipt', 'share a receipt', 'divide', 'who pays', 'roommate'], 'When you add a receipt, tap Split between people (you need 2 or more profiles), then pick who each item is for. Tax is shared out by what each person\'s items cost, and each person\'s tab shows only their part.', 'add_receipt'],
    [['keep the photo', 'keep photo', 'save the photo', 'receipt photo', 'photo of the receipt', 'picture of the receipt', 'see the photo', 'original receipt', 'delete photo'], 'Leave "Keep a picture of this receipt" on when you add one, or open a receipt\'s Details to add a photo later. Pictures stay on that device only: they\'re never uploaded, aren\'t in exports, and your family can\'t see them. Settings > Your data shows how much space they take and can delete them all.', 'data'],
    [['tag', 'add a tag', 'label', 'note', 'add a note', 'memo', 'reimburse', 'reimbursable', 'expense report', 'tax deductible', 'deductible', 'work expense', 'business expense'], 'Open a receipt and tap Details to add a note and tags like Work, Gift, Tax-deductible or Reimbursable, or make your own. Search finds notes and tags, and the chips under the search show every receipt with a tag, from every month.', 'receipts'],
    [['to check', 'check list', 'not sure', 'flagged', 'flag', 'doesn t add up', 'total doesn t match'], 'When Tilly isn\'t sure about a scan, like a total that doesn\'t add up or no date on the receipt, it goes on the to-check list. On Receipts, tap To check under the search, open the receipt, and fix anything with Edit receipt or tap Looks right.', 'receipts'],
    [['regret', 'worth it', 'thumbs down', 'impulse', 'impulse buy', 'buyer s remorse', 'waste of money', 'wasted'], 'Mark items Worth it or Regret from a receipt\'s Details, or answer one at a time in Insights > Ways to save, under Worth it?. Tilly totals what you regret and what was worth it, so you can spot the buys to skip next time.', 'save'],
    [['badge', 'streak', 'no spend', 'no spend day', 'achievement', 'stamp'], 'A no-spend day is one where you bought nothing (bills and subscriptions don\'t count). Insights > Streaks & badges shows your streak, a calendar of no-spend days and 15 badges to earn, like a week without spending or a full year of receipts.', 'badges'],
    [['year in review', 'month in review', 'wrapped', 'recap', 'look back', 'my year', 'end of year', 'year end'], 'Insights > Months & tax opens your month and year in review: a quick story of what you spent, your top category and store, your biggest receipt, no-spend days and more, ending with a card you can share. In December and January it\'s on Home too.', 'review'],
    [['dark mode', 'light mode', 'theme', 'white background', 'too dark', 'night mode', 'appearance'], 'Settings > Preferences > Theme switches between Dark, Light and Auto. Auto matches your phone or computer.', 'prefs'],
    [['face id', 'touch id', 'fingerprint', 'lock', 'app lock', 'lock the app', 'biometric', 'passcode'], 'In the phone app, Settings > Account has a Face ID lock (or Touch ID or fingerprint, depending on your phone). Tilly then asks for it when it opens and after a minute away, and the app switcher shows a lock screen instead of your spending.', 'account'],
    [['remind', 'remind me', 'reminder', 'notification', 'alert', 'before it renews'], 'In the phone app, Settings > Preferences has reminders: 1 or 3 days before a subscription renews, 3 days and 1 day before a return window closes, 30 and 7 days before a warranty ends, and a monthly one to add receipts.', 'prefs'],
    [['rate', 'rating', 'rate the app', 'leave a review', 'app store review', 'stars'], 'Thank you! In the Google Play app (and the App Store app once it\'s listed), Settings > Help & support > Rate Tilly opens Tilly\'s store page, where you can leave a rating.'],
    [['wrong', 'misread', 'scanner', 'mistake', 'fix', 'edit', 'change a receipt', 'delete a receipt', 'delete', 'remove', 'correct', 'typo', 'duplicate'], 'Open Receipts, tap Edit, then tap a receipt to change any line, the date, the store or whose it is. You can delete a whole receipt there too. When you scan, Tilly says if the items don\'t add up to the printed total. Good light and the whole receipt in the frame read best.', 'receipts'],
    [['several receipts', 'multiple receipts', 'more than one receipt', 'many receipts', 'lots of receipts', 'two receipts', 'at once', 'all at once', 'pile of receipts', 'long receipt', 'too long', 'two photos'], 'Lay your receipts side by side in one photo, or choose several photos at once. Tilly finds each receipt and takes you through them one at a time. For a long receipt, take the top half and the bottom half as two photos and choose both: Tilly joins them when they add up.', 'add_receipt'],
    [['seal', 'ring', 'petal', 'circle', 'pattern', 'swirl', 'drawing on home', 'ink', 'why is it green', 'color changed', 'colors changed', 'different color'], 'The seal on Home is drawn from what you spent that month. Each ring is a category, thicker when you spent more on it, and the edge has a petal for each day. Tap one to see its amount. Every month has its own ink, so the colors change with the month you\'re looking at. Pro can keep one ink all year, in Settings > Preferences.', null],
    [['2 step', 'two step', '2fa', 'two factor', 'authenticator', 'hacked', 'hack', 'security', 'secure', 'safe', 'encrypt', 'encrypted', 'stolen'], 'Turn on 2-step sign-in in Settings, then Account. Signing in will also need a 6-digit code from an authenticator app, so a stolen password isn\'t enough. Your data is encrypted on the way to our servers and while it\'s stored, and each account only sees its own data or its family\'s.', 'account'],
    [['tab', 'everyone', 'separate', 'together', 'switch between', 'just mine', 'only mine', 'each person', 'per person'], 'The tabs under the header switch between people. Everyone shows the whole household together, and tapping a name shows only that person\'s receipts, totals, insights and budget on every screen.', null],
    [['profile', 'person', 'people', 'member', 'family', 'kid', 'partner', 'spouse', 'husband', 'wife', 'mom', 'dad', 'rename', 'pet', 'business'], 'A profile is anyone or anything you want a separate total for: you, a partner, the kids, a pet or a side business. Add, rename, recolor or delete profiles in Settings > Profiles. Free accounts have up to 3, and Pro has no limit.', 'profiles'],
    [['budget', 'limit', 'allowance', 'overspend', 'over budget', 'per day', 'daily'], 'In Plan > Budgets, set a monthly budget and Tilly shows what\'s left and how much you can spend each day to stay on track. It warns you when a receipt pushes a budget past 80% or 100%. Pro adds a budget for each category and each person.', 'budgets'],
    [['goal', 'save for', 'saving for', 'vacation', 'fund', 'target'], 'In Plan > Savings goals, add something you\'re saving for with a target and a date. Tilly works out how much to put aside each month. Free accounts get one goal, and Pro has no limit.', 'goals'],
    [['subscription', 'netflix', 'spotify', 'recurring', 'bill', 'renew', 'rent', 'gym', 'membership'], 'In Plan > Subscriptions, add each recurring bill with its price and how often it renews. Tilly adds a charge on every renewal date, so it counts in your totals without typing it in.', 'subscriptions'],
    [['month', 'past', 'last month', 'history', 'year', 'all time', 'previous', 'older', 'trend'], 'Use the month picker at the top to see any month you\'ve tracked, or All time. Insights also has a 12-month trend and a month-by-month list you can tap.', 'insights'],
    [['where', 'went', 'money go', 'spent', 'spending', 'breakdown', 'category', 'categories', 'store', 'total', 'how much'], 'Insights shows where your money went, with a page each for Spending, Categories, Stores & prices, and Months & tax. Open them from the menu. On Home, the seal shows the month at a glance, with Where it went and Who spent it under it.', 'insights'],
    [['save', 'saving', 'save money', 'spend less', 'cheaper', 'tip', 'cut', 'cut back', 'reduce', 'lower', 'groceries', 'eating out', 'insight'], 'Insights > Ways to save has tips from your own receipts, like fees to skip, categories running high and stores that charge more for the same thing, each with what it could save. A monthly budget in Plan helps too.', 'save'],
    [['pro', 'premium', 'upgrade', 'cost', 'how much is', 'trial', 'free trial', 'subscribe', 'worth it'], 'Tilly Pro adds every way to save, the price tracker, budgets for each category and person, unlimited profiles and goals, monthly reports and Pro colors. It\'s $2.99 a month or $24.99 a year in the US. On the website you can try it free for 14 days with no card.', 'pro'],
    [['scan', 'photo', 'camera', 'picture', 'add', 'receipt', 'snap', 'type in', 'manually'], 'Tap Add receipt, pick whose it is, then take a photo or choose some. One photo can hold several receipts. Tilly reads the store, date, items, prices and tax right on your device, checks that they add up to the printed total, and the photo never leaves it. Look over each line, fix anything it misread, then add it. You can also type items in yourself.', 'add_receipt'],
    [['support', 'help', 'contact', 'bug', 'broken', 'problem', 'email', 'not working', 'crash', 'error', 'feedback'], 'If something isn\'t working, send us a message from Settings > Help & support > Contact support and we\'ll reply by email.', 'support'],
  ].map(([keys, a, act]) => [keys.map((k) => [new RegExp(`(^| )${k}(s|es|ed|ing|d)?( |$)`), k.includes(' ') ? 2 : 1]), a, act]);
  function guideAnswer(q) {
    const t = q.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    let best = null, top = 0;
    for (const [keys, a, act] of COACH_GUIDE) {
      const sc = keys.reduce((n, [re, w]) => n + (re.test(t) ? w : 0), 0);
      if (sc > top) { top = sc; best = [a, act]; }
    }
    if (!best) return "I'm not sure about that one. Try asking how to scan a receipt, set a budget, invite friends or get Pro, or send us a message.\n[[action:support]]";
    return best[0] + (best[1] ? `\n[[action:${best[1]}]]` : '');
  }

  let coachLog = [], coachBusy = false, coachOn = null, coachWaiting = null;
  const coachShareKey = () => 'tilly-coach-share-' + (userId() || mode);
  const coachShared = () => ls.get(coachShareKey()) === '1';
  // Nothing goes to the AI until the person allows it (App Store guideline 5.1.2(i)). Their answer is kept per account:
  // 'no', or the company they said yes to. A yes to another company (an older Tilly stored 'yes') doesn't count, so they're asked again.
  const COACH_AI = 'groq';
  const coachAiKey = () => 'tilly-coach-ai-' + (userId() || mode);
  const coachChoice = () => ls.get(coachAiKey());
  const coachReady = () => mode === 'remote' && coachOn === true && !!session && !session.offlineOnly && navigator.onLine;
  const coachYes = () => coachChoice() === COACH_AI;
  const coachAi = () => coachReady() && coachYes();
  const coachAsk = () => coachReady() && !coachYes() && coachChoice() !== 'no';
  function setCoachAi(on) {
    if (!on || !coachYes()) ls.set(coachShareKey(), '0'); // the summary needs a yes of its own, for whoever gets it
    ls.set(coachAiKey(), on ? COACH_AI : 'no');
  }
  async function loadCoachConfig() {
    if (coachOn != null || mode !== 'remote') return;
    try {
      const r = await fetch(COACH_FN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'config', ai: COACH_AI }) });
      if (r.ok) coachOn = !!(await r.json()).on;
    } catch { /* try again next time */ }
  }
  // What the coach sees when the person turns on their spending summary: totals by month, person, category and store,
  // plus budgets, goals, subscriptions and the ways to save. Never photos or single receipts.
  function spendingSummary() {
    const d = allData(), now = new Date(), out = [];
    const name = (id) => (d.profiles.find((p) => p.id === id) || { name: 'Someone removed' }).name;
    const keys = []; for (let i = 0; i < 4; i++) keys.push(iso(new Date(now.getFullYear(), now.getMonth() - i, 1)).slice(0, 7));
    const tabP = scopeId() && d.profiles.find((p) => p.id === scopeId());
    out.push(`Amounts in ${cur()}. Today is ${iso(now)}. Month on screen: ${fmtMonth(month || thisMonth())}. Profile tab: ${tabP ? tabP.name : 'Everyone'}. Plan: ${isPro() ? 'Tilly Pro' : 'Free'}.`);
    out.push(`Profiles: ${d.profiles.map((p) => p.name).join(', ') || 'none yet'}.`);
    for (const k of keys) {
      const ps = d.purchases.filter((p) => p.date.slice(0, 7) === k), ts = d.taxes.filter((t) => t.date.slice(0, 7) === k);
      if (!ps.length) { out.push(`${fmtMonth(k)}: no receipts.`); continue; }
      const by = (fn) => { const m = new Map(); for (const p of ps) m.set(fn(p), (m.get(fn(p)) || 0) + p.price); return [...m].sort((a, b) => b[1] - a[1]); };
      const list = (rows, n) => rows.slice(0, n).map(([x, v]) => `${x} ${money(v)}`).join(', ');
      const n = new Set(ps.map((p) => p.receipt || `${p.date}|${p.store}|${p.profile_id}`)).size;
      out.push(`${fmtMonth(k)}${k === thisMonth() ? ` (so far, day ${now.getDate()} of ${daysIn(k)})` : ''}: ${money(r2(sum(ps, 'price') + sum(ts, 'tax')))} including ${money(sum(ts, 'tax'))} tax, ${plural(n, 'receipt')}. `
        + `By person: ${list(by((p) => name(p.profile_id)), 8)}. By category: ${list(by((p) => catInfo(p.category).name), 8)}. Top stores: ${list(by((p) => p.store || 'No store'), 6)}.`);
    }
    const live = budgets.filter(budgetLive);
    out.push(live.length ? 'Budgets this month: ' + live.map((b) => { const st = budgetState(b); return `${budgetName(b)} ${money(st.spent)} of ${money(b.amount)}, ${STATUS_TXT[st.status].toLowerCase()}`; }).join('; ') + '.' : 'Budgets: none set.');
    out.push(goals.length ? 'Savings goals: ' + goals.map((g) => `${g.name} ${money(g.saved)} of ${money(g.target)}${g.due ? ' by ' + g.due : ''}`).join('; ') + '.' : 'Savings goals: none.');
    const subs = d.subscriptions.filter((x) => x.active);
    if (subs.length) out.push('Subscriptions: ' + subs.map((x) => `${x.name} ${money(x.amount)} ${CADENCE[x.cadence].word.toLowerCase()} (${name(x.profile_id)})`).join('; ') + '.');
    try {
      const tips = scoped(() => visibleTips());
      if (tips.length) out.push(`Ways to save that Tilly found${tabP ? ' for ' + tabP.name : ''}: ` + tips.slice(0, 6).map((t) => t.title + (t.save >= 1 ? ` (about ${moneyWhole(t.save)} a month)` : '')).join('; ') + '.');
    } catch { /* tips are a bonus */ }
    return out.join('\n').slice(0, 7000);
  }
  // a reply, with simple lists and bold, and buttons for the screens it points to
  function coachBody(text) {
    const acts = [];
    const clean = text.replace(/\[\[action:([a-z_]+)\]\]/gi, (m, k) => { k = k.toLowerCase(); if (COACH_ACTIONS[k] && !acts.includes(k) && acts.length < 2) acts.push(k); return ''; })
      .replace(/\[\[[^\]]*\]?$/, '').trim();
    const inline = (str) => str.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? h('b', { text: part }) : document.createTextNode(part)));
    const frag = document.createDocumentFragment(); let para = null, list = null;
    for (const line of clean.split('\n')) {
      const m = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(line);
      if (!line.trim()) { para = null; list = null; continue; }
      if (m) {
        const ordered = /\d/.test(m[1]);
        if (!list || (list.tagName === 'OL') !== ordered) { list = h(ordered ? 'ol' : 'ul'); frag.append(list); }
        list.append(h('li', null, ...inline(m[2]))); para = null;
      } else {
        list = null;
        const txt = line.replace(/^#+\s*/, '');
        if (para) para.append(h('br'), ...inline(txt)); else { para = h('p', null, ...inline(txt)); frag.append(para); }
      }
    }
    return { frag, acts };
  }
  const coachHello = () => "Hi! I'm Tilly Coach. Ask me how to do anything in Tilly, or for ideas to spend a little less."
    + (coachAi() && !coachShared() ? ' To get tips based on your own numbers, turn on "Use my spending summary" below.' : '');
  function drawMsg(m) {
    if (m.role === 'user') return h('div', { class: 'msg me', text: m.text });
    const el = h('div', { class: 'msg coach' + (m.err ? ' err' : '') });
    if (m.pending && !m.text) { el.append(h('span', { class: 'typing', role: 'status', 'aria-label': 'Tilly Coach is writing' }, h('i'), h('i'), h('i'))); return el; }
    const { frag, acts } = coachBody(m.hello ? coachHello() : m.text);
    el.append(frag);
    if (!m.pending && acts.length) el.append(h('div', { class: 'msg-actions' }, acts.map((k) => h('button', { type: 'button', class: 'btn ghost small', text: COACH_ACTIONS[k][0], onclick: () => { closeSheets(); COACH_ACTIONS[k][1](); } }))));
    if (!m.pending && m.src === 'guide') el.append(h('small', { class: 'msg-src', text: 'From the Tilly guide' }));
    return el;
  }
  const COACH_CHIPS = ['How do I scan a receipt?', 'Where did my money go this month?', 'How can I spend less on groceries?', 'How do invites work?', 'What does Pro include?'];
  function drawCoach() {
    const log = $('coach-log'), ai = coachAi(), ask = coachAsk();
    $('coach-consent').hidden = !ask;
    for (const id of ['coach-log', 'coach-form']) $(id).hidden = ask;
    $('coach-chips').hidden = ask;
    document.querySelector('.coach-foot').hidden = ask;
    if (ask) { $('coach-sub').textContent = 'Choose how the coach answers'; return; }
    log.replaceChildren(...coachLog.map(drawMsg));
    log.scrollTop = log.scrollHeight;
    const fresh = !coachLog.some((m) => m.role === 'user');
    $('coach-chips').hidden = !fresh;
    if (fresh) $('coach-chips').replaceChildren(...COACH_CHIPS.map((q) => h('button', { type: 'button', class: 'chip', text: q, onclick: () => sendCoach(q) })));
    $('coach-new').hidden = fresh;
    $('coach-share').checked = coachShared();
    $('coach-share').closest('.coach-share').hidden = !ai;
    $('coach-sub').textContent = ai ? 'Ask about Tilly or your money' : mode === 'remote' && coachOn && !navigator.onLine ? 'Offline: answers from the guide' : 'Answers from the Tilly guide';
    $('coach-fine').textContent = ai ? "Tilly Coach uses an open AI model run by Groq and can make mistakes. It doesn't give financial, tax or legal advice."
      : coachReady() && coachChoice() === 'no' ? 'AI answers are off, so nothing you type is sent. Turn them on in Settings.' : "For anything the guide doesn't cover, contact support from Help.";
    $('coach-send').disabled = coachBusy;
  }
  async function openCoach(question) {
    if (!coachLog.length) coachLog.push({ role: 'assistant', hello: true, local: true, text: '' });
    drawCoach();
    openSheet('sheet-coach');
    setTimeout(() => $('coach-input').focus(), 60);
    await loadCoachConfig();
    if (!$('sheet-coach').hidden && !coachBusy) drawCoach();
    if (question) sendCoach(question);
    else if (coachAsk()) setTimeout(() => $('coach-allow').focus(), 60);
  }
  function chooseCoachAi(on) {
    setCoachAi(on);
    drawCoach();
    const q = coachWaiting; coachWaiting = null;
    if (q) sendCoach(q); else $('coach-input').focus();
  }
  const GUIDE_NOTE = {
    offline: "You're offline, so here's what the Tilly guide says.",
    daily_limit: (n) => `You've sent ${n || 'the most'} messages today, which is the daily limit. It resets tomorrow. Here's what the Tilly guide says.`,
    not_signed_in: 'Sign in again to use the coach. Meanwhile, here\'s what the Tilly guide says.',
    unreachable: "I couldn't reach the coach just now. Here's what the Tilly guide says.",
    busy: "The coach is busy right now. Here's what the Tilly guide says.",
    broken: "The coach's AI isn't working right now, and that's on our end. Here's what the Tilly guide says.",
  };
  async function sendCoach(text) {
    text = String(text || '').trim().slice(0, 800);
    if (!text || coachBusy) return;
    if (mode === 'remote' && coachOn == null) await loadCoachConfig();
    if (coachAsk()) { coachWaiting = text; drawCoach(); return; } // the answer waits for their choice
    coachLog.push({ role: 'user', text });
    const reply = { role: 'assistant', text: '', pending: true };
    coachLog.push(reply);
    coachBusy = true; drawCoach();
    const guide = (note) => { reply.text = (note ? note + '\n\n' : '') + guideAnswer(text); reply.src = 'guide'; };
    if (!coachAi()) {
      await new Promise((r) => setTimeout(r, 300));
      guide(mode === 'remote' && coachOn && !navigator.onLine ? GUIDE_NOTE.offline : '');
    } else {
      const FAIL = '\u001eCOACH_ERROR\u001e';
      try {
        let token = session.access_token;
        try { const { data } = await sb.auth.getSession(); if (data && data.session) { session = data.session; token = data.session.access_token; } } catch { /* use the one we have */ }
        // earlier questions go along only with the coach's own full answers, so guide answers and errors stay out
        const history = [];
        coachLog.forEach((m, i) => {
          const next = coachLog[i + 1];
          if (m.role !== 'user') return;
          if (next === reply) history.push({ role: 'user', text: m.text });
          else if (next && next.src === 'ai' && !next.err) history.push({ role: 'user', text: m.text }, { role: 'assistant', text: next.text });
        });
        const res = await fetch(COACH_FN, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify({ ai: COACH_AI, messages: history, summary: coachShared() ? spendingSummary() : '', where: STORE === 'stripe' ? (NATIVE ? 'stripe' : 'web') : STORE, tab: NAV_LABEL[navKey()] || tab }) });
        if (!res.ok) { const d = await res.json().catch(() => ({})); throw { code: d.error || 'server_error', limit: d.limit }; }
        const reader = res.body.getReader(), dec = new TextDecoder();
        let last = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          reply.text += dec.decode(value, { stream: true });
          if (reply.text.includes(FAIL)) throw { code: 'stopped' };
          if (Date.now() - last > 50 && !$('sheet-coach').hidden) {
            last = Date.now();
            const log = $('coach-log'), near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
            if (log.lastElementChild) log.lastElementChild.replaceWith(drawMsg(reply));
            if (near) log.scrollTop = log.scrollHeight;
          }
        }
        reply.text = reply.text.trim();
        reply.src = 'ai';
        if (!reply.text) throw { code: 'empty' };
      } catch (e) {
        const c = e && e.code, partial = reply.text.split(FAIL)[0].trim();
        if (c === 'stopped' && partial) { reply.text = partial + '\n\nThe coach stopped part-way through. Ask again for the rest.'; reply.err = true; }
        else if (c === 'coach_off') { coachOn = false; guide(''); }
        else if (c === 'daily_limit') guide(GUIDE_NOTE.daily_limit(e.limit));
        else if (c === 'not_signed_in') guide(GUIDE_NOTE.not_signed_in);
        else if (c === 'coach_key') guide(GUIDE_NOTE.broken); // the AI company refused Tilly's key: waiting won't help
        else guide(isNetErr(e) ? GUIDE_NOTE.unreachable : GUIDE_NOTE.busy);
      }
    }
    reply.pending = false; coachBusy = false;
    drawCoach();
  }
  const fitCoachInput = () => { const t = $('coach-input'); t.style.height = 'auto'; t.style.height = Math.min(140, t.scrollHeight + 2) + 'px'; };
  $('open-coach').addEventListener('click', () => openCoach());
  $('help-coach').addEventListener('click', () => { closeSheets(); openCoach(); });
  $('help-tour').addEventListener('click', () => { closeSheets(); if ($('app').hidden) openIntro(false); else startTour(); });
  $('coach-form').addEventListener('submit', (e) => { e.preventDefault(); if (coachBusy) return; const t = $('coach-input').value; $('coach-input').value = ''; fitCoachInput(); sendCoach(t); });
  $('coach-input').addEventListener('input', fitCoachInput);
  $('coach-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('coach-form').requestSubmit(); } });
  $('coach-new').addEventListener('click', () => { if (coachBusy) return; coachLog = [{ role: 'assistant', hello: true, local: true, text: '' }]; drawCoach(); $('coach-input').focus(); });
  $('coach-share').addEventListener('change', (e) => { ls.set(coachShareKey(), e.target.checked ? '1' : '0'); });
  $('coach-allow').addEventListener('click', () => chooseCoachAi(true));
  $('coach-deny').addEventListener('click', () => chooseCoachAi(false));

  // ---------- TOUR ----------
  // A one-minute look around: the first time a new account opens Tilly, and any time from Help.
  const TOUR = [
    { title: 'Welcome to Tilly', text: "Here's a one-minute look around, so you know where everything is." },
    { sel: ['.seal-box'], title: 'Your month, as a seal', text: 'It\u2019s drawn from what you spent. Each ring is a category and each petal on the edge is a day. Tap one to see its amount.' },
    { sel: ['#who-tabs'], title: 'A tab for each person', text: 'Tap a name to see only their spending on every screen. Everyone shows all of you together.' },
    { sel: ['#open-add', '#open-add-side'], title: 'Add a receipt', text: 'Snap a photo and Tilly reads the items and prices for you, right on your device. You can also type them in.' },
    { sel: ['#open-menu'], title: 'Everything else is in the menu', text: 'Receipts, returns, plans, insights and settings are in here. A title with an arrow opens a menu of its own, with its pages.' },
    { sel: ['.side [data-nav="receipts"]'], title: 'Every receipt', text: 'Search, fix or delete any receipt. Each one keeps its store, items and tax.' },
    { sel: ['#side-main [data-menu="plan"]'], title: 'Plan ahead', text: 'Budgets, savings goals and subscriptions. A title with an arrow, like this one, opens a menu of its own, and Menu at the top takes you back.' },
    { sel: ['#side-main [data-menu="insights"]'], title: 'Ways to save', text: 'See where your money went, with tips that show how much each change could save.' },
    { sel: ['.top .pill-select'], title: 'Any month', text: 'Look back at any month, or see all time. Every month has its own ink, so you always know where you are.' },
    { sel: ['#open-coach'], title: 'Ask Tilly Coach', text: 'Stuck or curious? Ask the coach anything about the app, or for ideas to spend less.' },
    { sel: ['#side-main [data-menu="settings"]'], title: 'Settings', text: 'Profiles, family sharing, Pro, your data and your account. Help is at the bottom.' },
    { title: "You're all set", text: () => (tourAddFirst() ? 'Add your first receipt to get started. You can take this tour again from Help.' : 'You can take this tour again any time from Help.'), last: true },
  ];
  let tourSteps = [], tourAt = 0, tourTimers = [];
  const tourAddFirst = () => mode === 'remote' && !allData().purchases.length;
  const visibleEl = (sels) => {
    for (const q of sels || []) {
      const el = document.querySelector(q);
      if (!el || el.closest('[hidden]') || !el.getClientRects().length || !el.offsetWidth || getComputedStyle(el).visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.right > 0 && r.left < window.innerWidth) return el;
    }
    return null;
  };
  function maybeTour() {
    if (mode !== 'remote' || !loaded || !userId() || $('app').hidden) return false;
    if (!profiles.length && !ls.get('tilly-welcomed-' + userId())) return false; // the welcome comes first
    if (ls.get('tilly-tour-' + userId()) !== 'new' || openSheetEls().length || !$('tour').hidden) return false;
    startTour();
    return true;
  }
  function startTour() {
    if (!loaded) return;
    closeSheets(); setTab('home'); window.scrollTo(0, 0);
    tourSteps = TOUR.filter((t) => !t.sel || visibleEl(t.sel));
    tourAt = 0;
    document.documentElement.classList.add('touring');
    $('tour').hidden = false;
    showTourStep();
  }
  function endTour(addNow) {
    tourTimers.forEach(clearTimeout); tourTimers = [];
    $('tour').hidden = true;
    document.documentElement.classList.remove('touring');
    if (userId()) ls.set('tilly-tour-' + userId(), 'done');
    if (addNow) openAdd(); else if ($('open-coach')) $('open-coach').focus({ preventScroll: true });
  }
  function placeTour() {
    const step = tourSteps[tourAt]; if (!step || $('tour').hidden) return;
    const hole = $('tour-hole'), card = $('tour-card'), el = step.sel && visibleEl(step.sel);
    const W = window.innerWidth, H = window.innerHeight, cw = card.offsetWidth, ch = card.offsetHeight, pad = 6, gap = 14;
    if (!el) {
      hole.classList.add('none');
      card.style.left = Math.round((W - cw) / 2) + 'px'; card.style.top = Math.round(Math.max(16, (H - ch) / 2)) + 'px';
      return;
    }
    const r = el.getBoundingClientRect();
    hole.classList.remove('none');
    const top = Math.max(4, r.top - pad), bottom = Math.min(H - 4, r.bottom + pad), left = Math.max(4, r.left - pad), right = Math.min(W - 4, r.right + pad);
    const round = Math.min(r.width, r.height) <= 64 && Math.abs(r.width - r.height) < 12;
    Object.assign(hole.style, { left: left + 'px', top: top + 'px', width: (right - left) + 'px', height: (bottom - top) + 'px', borderRadius: round ? '999px' : '18px' });
    // the card goes below the spotlight, or above it when there's no room, or beside it on wide screens
    let x = Math.min(W - cw - 12, Math.max(12, (left + right) / 2 - cw / 2)), y = bottom + gap;
    if (y + ch > H - 12) y = top - gap - ch;
    if (y < 12) {
      if (right + gap + cw < W - 12) { x = right + gap; y = Math.min(H - ch - 12, Math.max(12, (top + bottom) / 2 - ch / 2)); }
      else if (left - gap - cw > 12) { x = left - gap - cw; y = Math.min(H - ch - 12, Math.max(12, (top + bottom) / 2 - ch / 2)); }
      else y = Math.max(12, H - ch - 12);
    }
    card.style.left = Math.round(x) + 'px'; card.style.top = Math.round(y) + 'px';
  }
  function showTourStep() {
    const step = tourSteps[tourAt], n = tourSteps.length;
    $('tour-count').textContent = `${tourAt + 1} of ${n}`;
    $('tour-title').textContent = step.title;
    $('tour-text').textContent = typeof step.text === 'function' ? step.text() : step.text;
    $('tour-dots').replaceChildren(...tourSteps.map((_, i) => h('i', { class: i === tourAt ? 'on' : '' })));
    $('tour-back').hidden = tourAt === 0;
    $('tour-next').textContent = step.last ? (tourAddFirst() ? 'Add my first receipt' : 'Done') : tourAt === 0 ? "Let's go" : 'Next';
    $('tour-skip').textContent = step.last ? 'Close' : 'Skip tour';
    const el = step.sel && visibleEl(step.sel);
    if (el) { const r = el.getBoundingClientRect(); if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' }); }
    placeTour();
    // the receipt prints in, and fonts can arrive late: place it again once things settle
    tourTimers.forEach(clearTimeout);
    requestAnimationFrame(placeTour);
    tourTimers = [setTimeout(placeTour, 400), setTimeout(placeTour, 1250)];
    $('tour-next').focus({ preventScroll: true });
  }
  $('tour-next').addEventListener('click', () => { const step = tourSteps[tourAt]; if (step.last) { endTour(tourAddFirst()); return; } tourAt++; showTourStep(); });
  $('tour-back').addEventListener('click', () => { if (tourAt > 0) { tourAt--; showTourStep(); } });
  $('tour-skip').addEventListener('click', () => endTour(false));
  // while the tour is open it has the keyboard: Esc skips, arrows move, and Tab stays in the card
  document.addEventListener('keydown', (e) => {
    if ($('tour').hidden) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Escape') { stop(); endTour(false); }
    else if (e.key === 'ArrowRight' && !e.altKey) { stop(); $('tour-next').click(); }
    else if (e.key === 'ArrowLeft' && !e.altKey) { stop(); if (tourAt > 0) $('tour-back').click(); }
    else if (e.key === 'Tab') {
      const f = [...$('tour-card').querySelectorAll('button')].filter((b) => !b.hidden), i = f.indexOf(document.activeElement);
      if (i === -1) { stop(); f[0].focus(); }
      else if (e.shiftKey && i === 0) { stop(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { stop(); f[0].focus(); }
    }
  }, true);
  window.addEventListener('resize', () => { if (!$('tour').hidden) placeTour(); });

  // ---------- GET THE APP ----------
  let installPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('ga-install').hidden = false; });
  window.addEventListener('appinstalled', () => { installPrompt = null; $('ga-install').hidden = true; toast('Tilly is installed'); });
  const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const IS_ANDROID = /Android/i.test(navigator.userAgent);
  let apk = null;   // { url, version } once we know there's a release
  async function findApk() {
    if (apk) return apk;
    try {
      const r = await fetch(RELEASE_API, { headers: { accept: 'application/vnd.github+json' } });
      if (!r.ok) return null;
      const rel = await r.json(), a = (rel.assets || []).find((x) => x.name === 'tilly.apk');
      if (a) apk = { url: a.browser_download_url, version: String(rel.tag_name || '').replace(/^v/, '') };
    } catch {}
    return apk;
  }
  function drawApk() {
    $('ga-apk').hidden = !apk;
    if (apk) { $('ga-apk').href = apk.url; $('ga-apk').textContent = `Download for Android${apk.version ? ' (' + apk.version + ')' : ''}`; }
    $('ga-apk-soon').hidden = !!apk;
  }
  function openGetApp() {
    drawApk();
    findApk().then(drawApk);
    // the row for this device goes first
    const list = $('ga-list'), first = IS_ANDROID ? 'ga-android' : IS_IOS ? 'ga-ios' : 'ga-desktop';
    list.prepend($(first));
    for (const id of ['ga-android', 'ga-ios', 'ga-desktop']) $(id).classList.toggle('here', id === first);
    $('ga-install').hidden = !installPrompt;
    openSheet('sheet-getapp');
  }
  $('auth-getapp').addEventListener('click', openGetApp);
  $('ga-install').addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    try { await installPrompt.userChoice; } catch {}
    installPrompt = null; $('ga-install').hidden = true;
  });

  function accentRow() {
    const pro = isPro(), on = pro || mode === 'demo' ? curAccent() : 'gold';
    return setRow(h('span', { class: 'lbl-pro' }, 'Ink', pro ? null : proChip('tiny')), pro ? (on === 'gold' ? 'A new one every month.' : `${ACCENTS.find((x) => x[0] === on)[1]}, all year.`) : 'A new one every month. Keep one all year with Pro.',
      h('div', { class: 'accent-pick', role: 'radiogroup', 'aria-label': 'Ink' }, ACCENTS.map(([k, name, ink]) => h('button', {
        type: 'button', class: 'swatch sm' + (ink ? '' : ' months'), role: 'radio', 'aria-checked': String(on === k), 'aria-label': name, title: name, c: ink ? `oklch(.72 ${.12 * (ink[2] || 1)} ${ink[0]})` : null,
        onclick: () => { if (k !== 'gold' && !requirePro('colors')) return; ls.set('tilly-accent', k); applyAccent(); render(); } }))));
  }
  function helpCard() {
    const row = (ic, label, fn) => h('button', { class: 'list-link', onclick: fn }, h('span', { class: 'll-ic' }, icon(ic)), h('span', { text: label }), icon('chev'));
    return card(null, null,
      h('div', { class: 'list-links' },
        row('coach', 'Ask Tilly Coach', () => openCoach()),
        row('help', 'Help and common questions', () => openSheet('sheet-help')),
        row('map', 'Take the tour', () => startTour()),
        row('mail', 'Contact support', () => openSupport()),
        row('spark', "What's new", () => openSheet('sheet-new')),
        NATIVE ? null : row('phone', 'Get the app', openGetApp),
        row('doc', 'Terms of Service', () => openDoc('terms')),
        row('shield', 'Privacy Policy', () => openDoc('privacy')),
        row('info', 'Open-source licenses', () => openDoc('licenses')),
        RATE_URL ? row('star', 'Rate Tilly', openRatePage) : null),
      h('p', { class: 'fine version', text: `Tilly ${APP_VERSION}${NATIVE ? ' · ' + (PLATFORM === 'ios' ? 'iPhone' : 'Android') + ' app' : ''}` }));
  }
  function viewSettings() {
    const SET_TITLE = { profiles: 'Profiles', family: 'Family sharing', pro: 'Pro & invites', prefs: 'Preferences', data: 'Your data', account: mode === 'demo' ? 'Your account' : 'Account', help: 'Help & support' };
    if (!SET_TITLE[setSeg]) setSeg = 'profiles';
    const head = h('div', { class: 'section-head' }, h('h2', { class: 'section-title', text: SET_TITLE[setSeg] }));
    const profilesCard = () => {
      const list = h('div', { class: 'plist' }, profiles.map((p) => {
        const n = purchases.filter((x) => x.profile_id === p.id);
        return h('div', { class: 'prow' }, avatar(p.name, colorVar(p.color), 'round solid'),
          h('div', { style: { minWidth: 0 } }, h('div', { class: 'prow-name', text: p.name }), h('div', { class: 'prow-sub', text: `${money(sum(n, 'price'))} · ${plural(n.length, 'item')}` })),
          h('button', { class: 'btn ghost small', text: 'Edit', onclick: () => openProfileSheet(p) }));
      }));
      if (!profiles.length) list.append(h('p', { class: 'empty', text: 'No profiles yet.' }));
      return card(null, 'A profile is anyone or anything you want a separate total for.', list,
        h('button', { class: 'btn primary', style: { marginTop: '14px' }, onclick: () => openProfileSheet(null) }, icon('plus'), 'New profile'));
    };
    const prefsCards = () => [
      card('Appearance', null,
        setRowI('Theme', 'Auto matches your phone or computer: light when it\u2019s set to light, dark when it\u2019s set to dark.', segPick('Theme', [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']], themePref(), (k) => { ls.set('tilly-theme', k); applyTheme(); render(); })),
        accentRow()),
      card('Defaults', null,
        setRowI('Currency', cur() === '$' ? 'Amounts are saved in US dollars. Pick another currency to convert everything at the latest exchange rate.' : `Converted from US dollars at 1 USD = ${rate().toLocaleString('en-US', { maximumFractionDigits: 4 })} ${CUR[cur()].code}${fx && fx.date ? ` (rate from ${fmtDate(fx.date)})` : ''}. New receipts are entered in ${CUR[cur()].code}.`, (() => {
          const sel = h('select', { class: 'set-select', 'aria-label': 'Currency' }, CURRENCIES.map((c) => new Option(`${c} ${CUR[c].code}`, c))); sel.value = cur();
          sel.addEventListener('change', async () => {
            const want = sel.value;
            if (want !== '$' && !(await loadRates(!fx))) { sel.value = cur(); toast("Couldn't get exchange rates. Connect to the internet and try again."); return; }
            setPref('currency', want); heroShown = null; render();
          });
          return sel; })()),
        setRowI('Open on', 'Which month shows first when you open Tilly.', segPick('Open on', [['latest', 'Latest'], ['all', 'All time']], prefs.start, (k) => { setPref('start', k); month = k === 'all' ? 'all' : monthList()[0] || 'all'; render(); }))),
      card('Notifications', null,
        NATIVE
          ? setRowI('Monthly reminder', "On the 1st at 9 AM, with last month's total.", segPick('Monthly reminder', [['off', 'Off'], ['on', 'On']], prefs.reminder ? 'on' : 'off', (k) => setReminder(k === 'on')))
          : setRowI('Monthly reminder', 'Get it in the Tilly phone app. Here, Home shows a recap of last month during the first week.', h('span', { class: 'set-val', text: 'In the app' })),
        NATIVE
          ? setRowI('Before a subscription renews', 'A heads-up at 9 AM, so you can cancel anything you no longer use.', segPick('Before a subscription renews', [['0', 'Off'], ['1', '1 day'], ['3', '3 days']], String(alertPrefs().renew), (k) => { ls.set('tilly-renew-days', k); if (k !== '0') askAlertsPermission(); else scheduleAlerts(); render(); }))
          : setRowI('Before a subscription renews', 'Get a heads-up before a subscription renews in the Tilly phone app.', h('span', { class: 'set-val', text: 'In the app' })),
        NATIVE
          ? setRowI('Returns and warranties', '3 days and 1 day before a return window closes, and 30 and 7 days before a warranty ends.', segPick('Returns and warranties', [['off', 'Off'], ['on', 'On']], alertPrefs().returns ? 'on' : 'off', (k) => { ls.set('tilly-return-alerts', k); if (k === 'on') askAlertsPermission(); else scheduleAlerts(); render(); }))
          : null),
    ];
    const dataCards = () => {
      const out = [card(null, null,
        setRowI('Export', 'Download every receipt as a spreadsheet file (CSV).', h('button', { class: 'btn ghost small', text: 'Export', disabled: !purchases.length, onclick: exportCsv })),
        setRowI('Full backup', 'Everything in your account in one file (JSON).', h('button', { class: 'btn ghost small', text: 'Download', onclick: exportJson })),
        setRowI(h('span', { class: 'lbl-pro' }, 'Monthly report', isPro() ? null : proChip('tiny')), NATIVE ? 'Open Tilly on the web to save a PDF report.' : 'A one-page PDF of the month you have open.', h('button', { class: 'btn ghost small', text: 'Make PDF', disabled: NATIVE || !purchases.length, onclick: printReport })),
        photoRow(),
        // who gets the questions is said right here, not behind the i: switching this on is a yes too
        mode === 'remote' ? setRow('AI answers in Tilly Coach', coachYes() ? 'Your questions go to Groq, the company that runs the AI. Off, the coach uses the Tilly guide and sends nothing.' : 'Turn this on and your questions go to Groq, the company that runs the AI. Until then, the coach uses the Tilly guide and sends nothing.',
          segPick('AI answers in Tilly Coach', [['off', 'Off'], ['on', 'On']], coachYes() ? 'on' : 'off', (k) => { setCoachAi(k === 'on'); render(); })) : null)];
      if (mode === 'remote' && !imported && !(fam && fam.in_family && !fam.owner)) {
        const input = h('input', { class: 'input', type: 'password', placeholder: 'Family passcode', 'aria-label': 'Family passcode', autocomplete: 'off' });
        const status = h('p', { class: 'status', 'aria-live': 'polite' });
        const btn = h('button', { class: 'btn primary', text: 'Import' });
        btn.addEventListener('click', async () => {
          if (!input.value.trim()) { status.className = 'status err'; status.textContent = 'Enter the family passcode first.'; return; }
          btn.disabled = true; status.className = 'status'; status.replaceChildren(h('span', { class: 'spin' }), 'Bringing your receipts over…');
          try {
            const d = await callAccount('import_legacy', { passcode: input.value.trim() }, true);
            toast(`Imported ${d.purchases} items`);
            month = null; await refresh(); setTab('home');
          } catch (e) {
            btn.disabled = false; status.className = 'status err';
            status.textContent = e.code === 'wrong_passcode' ? "That passcode didn't match." : e.code === 'already_imported' ? 'This account already imported that data.' : "Couldn't import right now. Check your connection and try again.";
          }
        });
        out.push(cardI('Coming from Family Spending?', 'Enter the family passcode from the old app to copy its receipts into this account. Mom and Dad are added as profiles.', h('div', { class: 'import-row' }, input, btn), status));
      }
      return out;
    };
    const accountCards = () => {
      if (mode === 'demo') return [card('Like what you see?', 'Create a free account to track your own receipts.', h('button', { class: 'btn primary', text: 'Create account', onclick: () => leaveDemo(true) }), h('button', { class: 'btn ghost', style: { marginTop: '10px' }, text: 'Leave the demo', onclick: () => leaveDemo(false) }))];
      const newCode = async () => { const d = await callAccount('new_recovery_code', {}, true); recoveryAt = new Date().toISOString(); render(); showCode(d.recovery_code, recoveryWas ? 'Your old code no longer works. Save this new one somewhere safe. It is shown only once.' : null); };
      const recoveryWas = !!recoveryAt;
      const codeBtn = recoveryAt
        ? armButton('btn ghost small', 'Replace', 'Tap again: the old code stops working', newCode)
        : h('button', { class: 'btn primary small', text: 'Create', onclick: async (e) => { e.target.disabled = true; try { await newCode(); } catch { e.target.disabled = false; toast("Couldn't create a code. Try again."); } } });
      if (!mfaInfo && !mfaLoading) loadMfa();
      return [card(null, null,
        !recoveryAt ? h('p', { class: 'warn-note', style: { marginBottom: '12px' }, text: "You don't have a recovery code yet. Create one so you can reset your password if you forget it." }) : null,
        setRow('Email', (session && session.user && session.user.email) || '', null),
        setRow('Password', null, h('button', { class: 'btn ghost small', text: 'Change', onclick: () => openPasswordSheet(false) })),
        setRowI('Recovery code', 'Use it to reset a forgotten password. It is shown only once, so keep it somewhere safe.', codeBtn, recoveryAt ? `Created ${fmtDate(recoveryAt.slice(0, 10))}` : 'Not set up yet'),
        setRowI('2-step sign-in', "With it on, signing in also needs a 6-digit code from an authenticator app on your phone, so a stolen password isn't enough.",
          mfaInfo && !mfaInfo.error ? (mfaInfo.on ? armButton('btn ghost small', 'Turn off', 'Tap again to turn off', mfaOff) : h('button', { class: 'btn primary small', text: 'Turn on', onclick: startMfaSetup })) : null,
          !mfaInfo || mfaInfo.error ? (mfaInfo ? "Couldn't check. Connect to the internet and try again." : 'Checking…') : mfaInfo.on ? `On since ${fmtDay(mfaInfo.factor.created_at)}` : 'Off'),
        BioP && bio ? setRowI(`${bioName()} lock`, `Tilly asks for ${bioName()} when it opens, and when you come back after a minute away. The app switcher shows a lock screen instead of your spending.`,
          segPick(`${bioName()} lock`, [['off', 'Off'], ['on', 'On']], lockOn() ? 'on' : 'off', (k) => setLock(k === 'on')), lockOn() ? 'On for this device' : 'Off') : null,
        setRow('Sign out', 'On this device.', h('button', { class: 'btn ghost small', text: 'Sign out', onclick: signOut })),
        setRowI('Sign out everywhere', 'Signs out on every phone and computer, this one too. Use it if you lose a device.', armButton('btn ghost small', 'Sign out all', 'Tap again', signOutEverywhere)),
        setRowI('Delete account', fam && fam.in_family ? (fam.owner ? (fam.members.length > 1 ? 'Removes your account for good. Your family keeps its profiles and receipts, and the next person in it takes it over.' : 'Removes your account, your family, its profiles and every receipt for good.') : `Removes your account for good. ${fam.name} keeps its profiles and receipts.`) : 'Removes your account, profiles and every receipt for good.', armButton('danger-link', 'Delete', 'Tap again to delete everything', async () => {
          await callAccount('delete_account', { confirm: 'DELETE' }, true);
          await leaveDevice(true);
          try { await sb.auth.signOut({ scope: 'local' }); } catch {}
          session = null; mode = null; showAuth('up'); toast('Your account was deleted');
        }), paidLive(ent) && (ent.source === 'apple' || ent.source === 'google') && !ent.cancel_at_period_end
          ? `It doesn't cancel your ${ent.source === 'apple' ? 'App Store' : 'Google Play'} subscription, so cancel that first in ${ent.source === 'apple' ? 'your Apple Account settings' : 'Google Play'}.` : null))];
    };
    const SECTIONS = {
      profiles: () => [profilesCard()],
      family: () => [familyCard()],
      pro: () => [proCard(), inviteCard()],
      prefs: prefsCards,
      data: dataCards,
      account: accountCards,
      help: () => [helpCard()],
    };
    return [head, subNav('settings'), ...SECTIONS[setSeg]()];
  }

  // ---------- render ----------
  function renderMonthSelect() {
    const s = $('month'), months = monthList(), label = fmtMonth;
    s.replaceChildren(new Option('All time', 'all'), ...months.map((m) => new Option(label(m), m)));
    s.value = month || 'all';
  }
  function render() {
    closePop();
    renderMonthSelect();
    const nk = navKey();
    document.querySelectorAll('.side [data-nav]').forEach((b) => b.setAttribute('aria-current', b.dataset.nav === nk ? 'page' : 'false'));
    document.querySelectorAll('.side [data-menu]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.menu === tab)));
    const view = $('view');
    const keepFocus = document.activeElement && document.activeElement.id === 'receipt-search';
    if (loadError && !loaded) { view.replaceChildren(h('div', { class: 'card empty' }, h('p', { text: "Couldn't load your receipts. Check your connection." }), h('button', { class: 'btn primary', style: { marginTop: '12px' }, text: 'Try again', onclick: refresh }))); return; }
    if (!loaded) { view.replaceChildren(h('div', { class: 'card empty' }, h('span', { class: 'spin' }), 'Loading your receipts…')); return; }
    $('month').closest('.pill-select').hidden = tab === 'plan' || tab === 'settings' || tab === 'returns';
    $('pro-badge').hidden = !isPro(); $('pro-badge-side').hidden = !isPro();
    applyAccent();
    const list = monthList(), at = list.indexOf(month);
    $('month-prev').disabled = at < 0 || at >= list.length - 1; $('month-next').disabled = at <= 0;
    $('month-prev').hidden = $('month-next').hidden = month === 'all' || list.length < 2 || $('month').closest('.pill-select').hidden;
    view.dataset.tab = tab; view.dataset.nav = nk; document.body.dataset.tab = tab;
    renderWho();
    const draw = () => (tab === 'receipts' ? viewReceipts() : tab === 'returns' ? viewReturns() : tab === 'insights' ? viewInsights() : tab === 'settings' ? viewSettings() : tab === 'plan' ? viewPlan() : viewHome());
    const kids = tab === 'settings' ? draw() : scoped(draw);
    view.replaceChildren(...kids.filter(Boolean));
    if (keepFocus && $('receipt-search')) { const i = $('receipt-search'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  function renderWho() {
    const bar = $('who-tabs'), show = loaded && profiles.length > 1 && tab !== 'settings';
    bar.hidden = !show;
    document.body.classList.toggle('has-who', show);
    if (!show) return;
    const cur = scopeId() || 'all';
    const tabBtn = (id, label, c, mark) => h('button', { type: 'button', role: 'tab', class: 'who', c, id: 'who-' + id, 'aria-selected': String(cur === id), tabindex: cur === id ? '0' : '-1', onclick: () => setWho(id) }, mark, h('span', { class: 'who-name', text: label }));
    bar.replaceChildren(
      tabBtn('all', 'Everyone', 'var(--accent)', h('span', { class: 'who-dots', 'aria-hidden': 'true' }, profiles.slice(0, 3).map((p) => h('i', { c: colorVar(p.color) })))),
      ...profiles.map((p) => tabBtn(p.id, p.name, colorVar(p.color), h('span', { class: 'who-av', 'aria-hidden': 'true', text: initial(p.name) }))));
    const on = bar.querySelector('[aria-selected="true"]');
    if (on) { const l = on.offsetLeft - 12, r = on.offsetLeft + on.offsetWidth + 12; if (l < bar.scrollLeft || r > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = Math.max(0, l); }
  }
  function setWho(id) {
    if ((scopeId() || 'all') === id) return;
    const hadFocus = !!(document.activeElement && document.activeElement.closest && document.activeElement.closest('#who-tabs'));
    filterProfile = id; editing = false;
    ls.set(whoKey(), id);
    render();
    window.scrollTo(0, 0);
    if (hadFocus) { const t = $('who-' + id); if (t) t.focus(); }
  }
  // arrow keys move between the profile tabs
  $('who-tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const all = [...$('who-tabs').querySelectorAll('[role="tab"]')], i = all.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length;
    all[j].click();
  });
  // section name -> [screen, part of it]. Every section has a button in the menu; the screen draws only that part.
  const NAV = {
    home: ['home'], receipts: ['receipts'], returns: ['returns'],
    budgets: ['plan', 'budgets'], goals: ['plan', 'goals'], subs: ['plan', 'subs'],
    save: ['insights', 'save'], spending: ['insights', 'spending'], categories: ['insights', 'categories'], stores: ['insights', 'stores'], months: ['insights', 'months'], badges: ['insights', 'badges'],
    profiles: ['settings', 'profiles'], family: ['settings', 'family'], pro: ['settings', 'pro'], prefs: ['settings', 'prefs'], data: ['settings', 'data'], account: ['settings', 'account'], help: ['settings', 'help'],
  };
  const navKey = () => (tab === 'plan' ? planSeg : tab === 'insights' ? insSeg : tab === 'settings' ? setSeg : tab);
  // what the coach is told about where the person is
  const NAV_LABEL = { home: 'Home', receipts: 'Receipts', returns: 'Returns & warranties', badges: 'Insights > Streaks & badges', budgets: 'Plan > Budgets', goals: 'Plan > Savings goals', subs: 'Plan > Subscriptions', save: 'Insights > Ways to save', spending: 'Insights > Spending',
    categories: 'Insights > Categories', stores: 'Insights > Stores & prices', months: 'Insights > Months & tax', profiles: 'Settings > Profiles', family: 'Settings > Family sharing', pro: 'Settings > Pro & invites',
    prefs: 'Settings > Preferences', data: 'Settings > Your data', account: 'Settings > Account', help: 'Settings > Help & support' };
  function setTab(name) {
    if (name === 'plan') name = planSeg;
    else if (name === 'insights') name = insSeg;
    else if (name === 'settings') name = setSeg;
    if (!NAV[name]) name = 'home';
    const [screen, part] = NAV[name];
    if (screen === 'plan') planSeg = part; else if (screen === 'insights') insSeg = part; else if (screen === 'settings') setSeg = part;
    const changed = tab !== screen || name !== lastNav;
    tab = screen; lastNav = name; editing = false;
    if (screen !== 'receipts') query = '';
    if (location.hash.slice(1) !== name) history.replaceState(null, '', '#' + name);
    closeMenu(false);
    if (wideNav.matches) showMenu(menuOf(screen));
    render();
    if (changed) {
      window.scrollTo(0, 0);
      const v = $('view'); v.classList.remove('fresh'); void v.offsetWidth; v.classList.add('fresh'); clearTimeout(setTab.t); setTab.t = setTimeout(() => v.classList.remove('fresh'), 900);
    }
  }
  // step to the month before or after: the arrows by the month, or a swipe across the seal
  function stepMonth(d) {
    const list = monthList(), i = list.indexOf(month) - d;
    if (month === 'all' || i < 0 || i >= list.length) return;
    month = list[i]; haptic('tick'); render();
  }
  $('month-prev').addEventListener('click', () => stepMonth(-1));
  $('month-next').addEventListener('click', () => stepMonth(1));
  let swipe = null;
  $('view').addEventListener('touchstart', (e) => { const t = e.touches[0]; swipe = e.touches.length === 1 && e.target.closest('.hero') ? { x: t.clientX, y: t.clientY } : null; }, { passive: true });
  $('view').addEventListener('touchend', (e) => { if (!swipe) return; const t = e.changedTouches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y; swipe = null; if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.7) stepMonth(dx < 0 ? 1 : -1); }, { passive: true });
  let lastNav = 'home';
  document.querySelectorAll('.side [data-nav]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.nav)));
  $('month').addEventListener('change', (e) => { month = e.target.value; render(); });
  $('pro-badge').addEventListener('click', () => setTab('pro'));
  $('pro-badge-side').addEventListener('click', () => setTab('pro'));

  // the menu: always there on wide screens, a drawer from the menu button on phones. It has two levels:
  // the titles, and behind each title that has pages (Plan, Insights, Settings) a menu of its own.
  const wideNav = matchMedia('(min-width: 64rem)');
  const menuOf = (screen) => ($('side-' + screen) ? screen : '');
  let menuAt = '';   // which title's menu is showing; '' is the titles
  function showMenu(name, still) {
    const side = $('side');
    menuAt = name;
    if (still) side.classList.add('still');
    side.querySelectorAll('.side-panel').forEach((el) => { const on = el.id === 'side-' + (name || 'main'); if (on && !el.classList.contains('on')) el.scrollTop = 0; el.classList.toggle('on', on); });
    if (still) { void side.offsetWidth; side.classList.remove('still'); }
  }
  function menuInto(name) {
    if (wideNav.matches) setTab(name); // there's room for the page beside its menu
    showMenu(name);
    const el = $('side-' + name);
    (el.querySelector('[aria-current="page"]') || el.querySelector('[data-nav]')).focus();
  }
  function menuBack() {
    const from = menuAt;
    if (!from) return false;
    showMenu('');
    $('side-main').querySelector(`[data-menu="${from}"]`).focus();
    return true;
  }
  function openMenu() {
    if (wideNav.matches) return;
    const side = $('side');
    showMenu('', true);
    side.classList.add('open'); $('side-scrim').hidden = false;
    document.documentElement.classList.add('side-open');
    $('open-menu').setAttribute('aria-expanded', 'true');
    for (const el of [document.querySelector('.top'), $('view'), $('open-add')]) if (el) el.inert = true;
    const cur = $('side-main').querySelector('[aria-current="page"], [aria-current="true"]') || $('side-main').querySelector('button');
    setTimeout(() => cur.focus(), 30);
  }
  function closeMenu(refocus = true) {
    const side = $('side');
    if (!side.classList.contains('open')) return;
    side.classList.remove('open'); $('side-scrim').hidden = true;
    document.documentElement.classList.remove('side-open');
    $('open-menu').setAttribute('aria-expanded', 'false');
    for (const el of [document.querySelector('.top'), $('view'), $('open-add')]) if (el) el.inert = false;
    if (refocus) $('open-menu').focus();
  }
  document.querySelectorAll('.side [data-menu]').forEach((b) => b.addEventListener('click', () => menuInto(b.dataset.menu)));
  document.querySelectorAll('.side-back').forEach((b) => b.addEventListener('click', menuBack));
  $('open-menu').addEventListener('click', openMenu);
  $('side-close').addEventListener('click', () => closeMenu());
  $('side-scrim').addEventListener('click', () => closeMenu());
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('side').classList.contains('open') && !menuBack()) closeMenu(); });
  wideNav.addEventListener('change', () => { closeMenu(false); showMenu(wideNav.matches ? menuOf(tab) : '', true); });
  // a row of chips at the top of a screen, to move between its sections without the menu
  const SUBNAV = {
    plan: [['budgets', 'Budgets'], ['goals', 'Goals'], ['subs', 'Subscriptions']],
    insights: [['save', 'Ways to save'], ['spending', 'Spending'], ['categories', 'Categories'], ['stores', 'Stores & prices'], ['months', 'Months & tax'], ['badges', 'Streaks & badges']],
    settings: [['profiles', 'Profiles'], ['family', 'Family'], ['pro', 'Pro & invites'], ['prefs', 'Preferences'], ['data', 'Your data'], ['account', 'Account'], ['help', 'Help']],
  };
  function subNav(screen) {
    const cur = navKey();
    const row = h('nav', { class: 'subnav', 'aria-label': { plan: 'Plan', insights: 'Insights', settings: 'Settings' }[screen] },
      SUBNAV[screen].map(([k, label]) => h('button', { type: 'button', class: 'chip', 'aria-current': k === cur ? 'page' : 'false', text: label, onclick: () => setTab(k) })));
    requestAnimationFrame(() => { const on = row.querySelector('[aria-current="page"]'); if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - 22; });
    return row;
  }
  const topBar = document.querySelector('.top');
  let lastY = 0;
  const markScrolled = () => {
    const y = window.scrollY; topBar.classList.toggle('scrolled', y > 4);
    if (Math.abs(y - lastY) > 6) { $('open-add').classList.toggle('small', y > lastY && y > 80); lastY = y; }
  };
  window.addEventListener('scroll', markScrolled, { passive: true }); markScrolled();
  window.addEventListener('hashchange', () => { if ($('app').hidden) return; const t = location.hash.slice(1); if (t && t !== tab) setTab(t); });

  // ---------- sheets ----------
  function openSheet(id) {
    const el = $(id);
    if (el.hidden) el.parentNode.append(el); // newest on top
    el.hidden = false;
    const x = el.querySelector('[data-close]'); if (x) x.focus();
  }
  const closeSheets = () => document.querySelectorAll('.sheet-bg').forEach((s) => (s.hidden = true));
  const openSheetEls = () => [...document.querySelectorAll('.sheet-bg')].filter((s) => !s.hidden);
  function closeTop() { const open = openSheetEls(), top = open[open.length - 1]; if (top && !('sticky' in top.dataset)) top.hidden = true; return !!top; }
  document.querySelectorAll('.sheet-bg').forEach((bg) => {
    bg.addEventListener('click', (e) => { if (e.target === bg && !('sticky' in bg.dataset)) bg.hidden = true; });
    bg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { bg.hidden = true; }));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeTop(); });
  // on phones, pull a sheet down by its top to put it away
  document.querySelectorAll('.sheet-head').forEach((head) => {
    const bg = head.closest('.sheet-bg'), sheet = head.closest('.sheet'); let d = null;
    head.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse' || e.target.closest('button') || innerWidth >= 640) return; d = { y: e.clientY, t: e.timeStamp, dy: 0 }; head.setPointerCapture(e.pointerId); sheet.style.animation = 'none'; sheet.style.transition = 'none'; });
    head.addEventListener('pointermove', (e) => { if (!d) return; d.dy = Math.max(0, e.clientY - d.y); sheet.style.transform = `translateY(${d.dy}px)`; });
    const end = (e) => {
      if (!d) return;
      const go = !('sticky' in bg.dataset) && (d.dy > 120 || (d.dy > 30 && d.dy / Math.max(1, e.timeStamp - d.t) > .6)); d = null;
      sheet.style.transition = 'transform .32s cubic-bezier(.2, .9, .25, 1)'; sheet.style.transform = go ? 'translateY(105%)' : '';
      setTimeout(() => { if (go) bg.hidden = true; sheet.style.cssText = ''; }, go ? 200 : 330);
    };
    head.addEventListener('pointerup', end); head.addEventListener('pointercancel', end);
  });

  // profile editor
  let pfEditing = null, pfColor = 'pink';
  function drawPfPreview() {
    const a = $('pf-avatar'); a.textContent = initial($('pf-name').value); a.className = 'avatar xl solid'; a.style.setProperty('--c', colorVar(pfColor));
    $('pf-colors').querySelectorAll('.swatch').forEach((s) => s.setAttribute('aria-checked', String(s.dataset.color === pfColor)));
  }
  $('pf-colors').append(...COLORS.map((c) => h('button', { type: 'button', class: 'swatch', role: 'radio', c: colorVar(c), 'data-color': c, 'aria-label': c, onclick: () => { pfColor = c; drawPfPreview(); } })));
  $('pf-name').addEventListener('input', drawPfPreview);
  function openProfileSheet(p) {
    if (!p && !isPro() && profiles.length >= FREE_PROFILES) { openPaywall('profiles'); return; }
    pfEditing = p;
    $('pf-title').textContent = p ? 'Edit profile' : 'New profile';
    $('pf-save').textContent = p ? 'Save changes' : 'Create profile';
    $('pf-name').value = p ? p.name : '';
    pfColor = p ? p.color : (COLORS.find((c) => !profiles.some((x) => x.color === c)) || COLORS[profiles.length % COLORS.length]);
    $('pf-err').textContent = '';
    const del = $('pf-delete'); del.hidden = !p; del.textContent = 'Delete profile'; del.dataset.armed = '';
    const used = profiles.map((x) => x.name.toLowerCase());
    $('pf-suggest').replaceChildren(...(p ? [] : ['Me', 'Partner', 'Household', 'Kids', 'Business'].filter((n) => !used.includes(n.toLowerCase())).map((n) => h('button', { type: 'button', text: n, onclick: () => { $('pf-name').value = n; drawPfPreview(); } }))));
    drawPfPreview();
    openSheet('sheet-profile');
    if (!p) $('pf-name').focus();
  }
  $('pf-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('pf-name').value.trim();
    if (!name) { $('pf-err').textContent = 'Give the profile a name.'; return; }
    if (profiles.some((x) => x.name.toLowerCase() === name.toLowerCase() && (!pfEditing || x.id !== pfEditing.id))) { $('pf-err').textContent = 'You already have a profile with that name.'; return; }
    $('pf-save').disabled = true;
    try {
      if (pfEditing) await db().updateProfile(pfEditing.id, name, pfColor); else await db().addProfile(name, pfColor);
      closeSheets(); toast(pfEditing ? 'Profile saved' : `${name} added`); await refresh();
    } catch { $('pf-err').textContent = "Couldn't save the profile. Try again."; }
    $('pf-save').disabled = false;
  });
  $('pf-delete').addEventListener('click', async () => {
    const del = $('pf-delete'); if (!pfEditing) return;
    const n = purchases.filter((x) => x.profile_id === pfEditing.id).length;
    if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = n ? `Tap again to delete ${pfEditing.name} and ${plural(n, 'item')}` : `Tap again to delete ${pfEditing.name}`; return; }
    del.disabled = true;
    try { await db().deleteProfile(pfEditing.id); closeSheets(); toast('Profile deleted'); await refresh(); }
    catch { $('pf-err').textContent = "Couldn't delete the profile. Try again."; }
    del.disabled = false;
  });

  // add receipt
  let addFor = null, photo = null, receiptTotal = null, batch = null;   // batch: the receipts found in the photos, and which one is showing
  function drawAddWho() {
    $('add-who').replaceChildren(...profiles.map((p) => h('button', { type: 'button', class: 'chip', c: colorVar(p.color), 'aria-pressed': String(addFor === p.id), onclick: () => { addFor = p.id; whoPicked = true; for (const r of $('lines').children) { const w = r.querySelector('.line-who'); if (w && !w.dataset.set) w.value = p.id; } drawAddWho(); updateSum(); } }, dot(colorVar(p.color)), p.name)));
  }
  function showReview(on) { $('review').hidden = !on; if (on) updateSum(); }
  // what the add sheet knows beyond its lines: details for the receipt, whether it's split, what the scan found
  let addMeta = null, addSplit = false, scanInfo = null, dateTouched = false, whoPicked = false;
  function drawAddMore() {
    $('add-more-body').replaceChildren(detailFields(addMeta, () => {}, /^\d{4}-\d{2}-\d{2}$/.test($('r-date').value) ? $('r-date').value : iso(new Date())));
  }
  function setSplit(on) {
    addSplit = !!on && profiles.length > 1;
    $('split-toggle').setAttribute('aria-pressed', String(addSplit));
    $('split-toggle').textContent = addSplit ? "Don't split" : 'Split between people';
    $('split-note').hidden = !addSplit;
    $('sheet-add').querySelector('.sheet').classList.toggle('splitting', addSplit);
    if (addSplit) for (const r of $('lines').children) { const w = r.querySelector('.line-who'); if (w && !w.dataset.set) w.value = addFor || profiles[0].id; }
    updateSum();
  }
  function openAdd(slip) {
    if (!loaded) return;
    if (!profiles.length) { toast('Create a profile first'); openProfileSheet(null); return; }
    slip = slip ? fullSlip(slip) : null;
    editingSlip = slip || null;
    photo = null; receiptTotal = null; scanInfo = null; dateTouched = false; batch = null; stopScan(); drawBatch();
    const m = (slip && slip.meta) || {};
    addMeta = { return_by: m.return_by || null, warranty_until: m.warranty_until || null, note: m.note || null, tags: (m.tags || []).slice() };
    $('add-title').textContent = slip ? 'Edit receipt' : 'Add a receipt';
    $('add-photo').hidden = !!slip;
    $('preview').hidden = true; $('preview').classList.remove('read'); $('scan-status').textContent = ''; $('scan-status').className = 'status';
    if (!slip && window.Scan) window.Scan.warm();      // get the reader ready while a photo is taken
    $('lines').replaceChildren();
    $('r-store').value = slip ? slip.store : ''; $('r-date').value = slip ? slip.date : iso(new Date());
    $('r-tax').value = slip ? inCur(sum(slip.taxes, 'tax')).toFixed(CUR[cur()].dp) : '0';
    if (slip) for (const it of slip.items.slice().sort((a, b) => String(a.item).localeCompare(String(b.item)))) addLine(it.item, inCur(it.price), it.category, it.profile_id, it.feel);
    $('save-status').textContent = ''; $('save-status').className = 'status';
    addFor = slip ? slip.profile_id : scopeId() || (profiles.length === 1 ? profiles[0].id : null);
    $('split-toggle').hidden = profiles.length < 2;
    setSplit(slip && (slip.people || []).length > 1);
    $('keep-photo').checked = keepPhotos();
    drawAddMore();
    $('add-more').open = !!(m.return_by || m.warranty_until || m.note || (m.tags || []).length);
    drawAddWho();
    showReview(!!slip);
    openSheet('sheet-add');
  }
  $('open-add').addEventListener('click', () => openAdd(null));
  $('open-add-side').addEventListener('click', () => openAdd(null));
  function onPhoto(e) {
    const f = [...(e.target.files || [])].filter((x) => /^image\//.test(x.type) || !x.type); e.target.value = '';
    if (f.length) readPhotos(f);
  }
  // Phone app: the native camera (on Android, Google's document scanner, which finds
  // the receipt's edges and flattens it), or the photo library.
  async function nativePhoto(source) { const b = await nativePhotos(source); if (b.length) readPhotos(b); }
  const nativePhotoBlob = async (source) => (await nativePhotos(source, 1))[0] || null;
  async function nativePhotos(source, most = 10) {
    const cancelled = (e) => /cancel|0006|0011|no image|not selected/i.test(String((e && (e.message || e.code)) || ''));
    try {
      let uris = null;
      if (source === 'camera' && DocScanner) {
        try {
          const { available } = await DocScanner.isGoogleDocumentScannerModuleAvailable();
          if (available) {
            const r = await DocScanner.scanDocument({ galleryImportAllowed: false, pageLimit: most, resultFormats: 'JPEG', scannerMode: 'FULL' });
            uris = r.scannedImages || []; if (!uris.length) return [];
          } else DocScanner.installGoogleDocumentScannerModule().catch(() => {});
        } catch (e) { if (cancelled(e)) return []; }
      }
      if (!uris) {
        const got = source === 'camera'
          ? [await Camera.takePhoto({ quality: 88, correctOrientation: true, editable: 'no' })]
          : (await Camera.chooseFromGallery({ mediaType: 0, allowMultipleSelection: most > 1, limit: most, editable: 'no', quality: 88 })).results || [];
        uris = got.filter(Boolean).map((r) => r.webPath || r.uri).filter(Boolean);
      }
      return await Promise.all(uris.map((u) => fetch(Cap.convertFileSrc(u)).then((res) => res.blob())));
    } catch (e) {
      if (cancelled(e)) return [];
      const denied = /denied|permission|0003|0005/i.test(String((e && (e.message || e.code)) || ''));
      toast(denied ? `Tilly needs ${source === 'camera' ? 'camera' : 'photo'} access. Turn it on in your phone's Settings.` : "Couldn't get the photo. Try again, or type the items.");
      return [];
    }
  }
  if (NATIVE && Camera) {
    document.querySelector('label[for="cam"]').addEventListener('click', (e) => { e.preventDefault(); nativePhoto('camera'); });
    document.querySelector('label[for="pick"]').addEventListener('click', (e) => { e.preventDefault(); nativePhoto('gallery'); });
  }
  $('cam').addEventListener('change', onPhoto);
  $('pick').addEventListener('change', onPhoto);
  function addLine(item = '', price = '', category = null, who = null, feel = null) {
    const name = h('input', { class: 'input', type: 'text', value: item, placeholder: 'Item', 'aria-label': 'Item', maxLength: 200 });
    const p = h('input', { class: 'input price', type: 'number', step: '0.01', inputMode: 'decimal', value: price === '' ? '' : Number(price).toFixed(CUR[cur()].dp === 0 ? 0 : 2), placeholder: '0.00', 'aria-label': 'Price' });
    const x = h('button', { type: 'button', class: 'rm', text: '✕', 'aria-label': 'Remove line' });
    const cs = catSelect(category || guessCategory(item, $('r-store').value)); cs.dataset.auto = category ? '' : '1';
    cs.addEventListener('change', () => { cs.dataset.auto = ''; });
    name.addEventListener('change', () => { if (cs.dataset.auto) cs.value = guessCategory(name.value, $('r-store').value); });
    const ws = h('select', { class: 'input line-who', 'aria-label': 'Who is this item for' }, profiles.map((pr) => new Option(pr.name, pr.id)));
    ws.value = who && profileById(who) ? who : addFor || (profiles[0] && profiles[0].id) || '';
    if (who) ws.dataset.set = '1';
    ws.addEventListener('change', () => { ws.dataset.set = '1'; updateSum(); });
    const row = h('div', { class: 'line' }, name, p, x, cs, ws);
    if (feel) row.dataset.feel = String(feel);
    x.addEventListener('click', () => { row.remove(); updateSum(); });
    name.addEventListener('input', updateSum); p.addEventListener('input', updateSum);
    $('lines').append(row);
    return name;
  }
  $('add-line').addEventListener('click', () => addLine().focus());
  const readLines = () => [...$('lines').children].map((r) => ({ item: r.children[0].value.trim(), price: r.children[1].value === '' ? NaN : Number(r.children[1].value), category: r.children[3].value,
    profile_id: addSplit && r.children[4] ? r.children[4].value : null, feel: Number(r.dataset.feel) || null }));
  $('split-toggle').addEventListener('click', () => setSplit(!addSplit));
  $('r-date').addEventListener('input', () => { dateTouched = true; });
  $('r-date').addEventListener('change', () => { if (addMeta) drawAddMore(); });
  $('r-store').addEventListener('change', () => { for (const r of $('lines').children) { const cs = r.children[3]; if (cs.dataset.auto) cs.value = guessCategory(r.children[0].value, $('r-store').value); } });
  function updateSum() {
    const lines = readLines().filter((l) => l.item || !isNaN(l.price));
    const items = r2(lines.reduce((s, l) => s + (isNaN(l.price) ? 0 : l.price), 0)), tax = Number($('r-tax').value) || 0;
    const row = (a, b, strong) => h('div', null, h(strong ? 'strong' : 'span', { text: a }), h(strong ? 'strong' : 'span', { class: 'mono', text: b }));
    $('sum').replaceChildren(row(`Items (${lines.length})`, fmtCur(items)), row('Tax', fmtCur(tax)), row('Total', fmtCur(r2(items + tax)), true));
    if (addSplit) {
      const rows = lines.filter((l) => !isNaN(l.price)).map((l) => ({ profile_id: l.profile_id || addFor, price: l.price }));
      const shares = new Map(taxShares(tax, rows, addFor));
      const people = [...new Set(rows.map((r) => r.profile_id))];
      if (people.length > 1) $('sum').append(h('div', { class: 'split-sum' }, people.map((id) => {
        const pr = profileById(id); if (!pr) return null;
        return h('span', { class: 'who', c: colorVar(pr.color) }, dot(colorVar(pr.color)), `${pr.name} ${fmtCur(r2(sum(rows.filter((r) => r.profile_id === id), 'price') + (shares.get(id) || 0)))}`);
      })));
    }
    if (cur() !== '$') $('sum').append(h('p', { class: 'note', text: `Enter amounts in ${CUR[cur()].code}. Saved as US$${toUsd(r2(items + tax)).toFixed(2)} at today's rate.` }));
    if (receiptTotal != null) { const off = r2(receiptTotal - r2(items + tax)); $('sum').append(Math.abs(off) > 0.02 ? h('p', { class: 'warn', text: `The receipt says ${fmtCur(receiptTotal)}, ${fmtCur(Math.abs(off))} ${off > 0 ? 'more' : 'less'}. Check the lines before adding.` }) : h('p', { class: 'match' }, icon('check'), 'Matches the total on the receipt')); }
    // the same store, date and total already saved? probably a second copy
    const d = $('r-date').value, store = $('r-store').value.trim().toLowerCase();
    if (!editingSlip && store && lines.length && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
      const dup = buildSlips(purchases.filter((p) => p.date === d), taxes.filter((t) => t.date === d))
        .find((x) => x.store.toLowerCase() === store && Math.abs(inCur(sum(x.items, 'price') + sum(x.taxes, 'tax')) - r2(items + tax)) < 0.02);
      if (dup) $('sum').append(h('p', { class: 'warn', text: `You already added a ${dup.store} receipt for this amount on ${fmtDate(d)}. Make sure this isn't the same one.` }));
    }
    const bad = lines.some((l) => !l.item || isNaN(l.price));
    $('save').disabled = !addFor || !lines.length || bad || !/^\d{4}-\d{2}-\d{2}$/.test($('r-date').value);
    const p = profileById(addFor);
    $('save').textContent = !p ? 'Pick a profile first' : editingSlip ? 'Save changes' : `Add to ${p.name}${nextReceipt() >= 0 ? ', then the next one' : ''}`;
  }
  $('r-tax').addEventListener('input', updateSum);
  $('r-date').addEventListener('input', updateSum);
  // a different photo, or none: back to the start of the sheet
  $('photo-new').addEventListener('click', () => { stopScan(); batch = null; photo = null; receiptTotal = null; scanInfo = null; drawBatch(); $('preview').hidden = true; $('lines').replaceChildren(); showReview(false); });
  $('photo-type').addEventListener('click', () => $('type-instead').click());
  $('type-instead').addEventListener('click', () => { stopScan(); batch = null; drawBatch(); $('preview').hidden = true; receiptTotal = null; if (!$('lines').children.length) addLine(); showReview(true); $('r-store').focus(); });
  // ---------- reading photos ----------
  // While a photo is read, its receipts get corners and each line lights up as it's understood.
  let shots = [], shotAt = 0, showing = null, reading = 0;
  const inkVars = () => { const cs = getComputedStyle(document.documentElement); return { h: parseFloat(cs.getPropertyValue('--h')) || 165, k: parseFloat(cs.getPropertyValue('--k')) || 1 }; };
  function stopScan() { reading++; if (showing) cancelAnimationFrame(showing); showing = null; $('shot').classList.remove('scanning'); $('scan-meter').hidden = true; for (const s of shots) if (s.url) URL.revokeObjectURL(s.url); shots = []; }
  function paintShot() {
    const cv = $('shot-words'), S = shots[shotAt], w = cv.clientWidth, h = cv.clientHeight; if (!S || !w) return false;
    const dpr = Math.min(3, devicePixelRatio || 1); if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'), now = performance.now(), quick = matchMedia('(prefers-reduced-motion: reduce)').matches, { h: hue, k } = inkVars(), ink = (l, a) => `oklch(${l} ${0.12 * k} ${hue} / ${a})`, ease = (t) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3; let moving = false;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const out = S.done ? 1 - ease((now - S.done) / 700) : 1; if (S.done && out > 0) moving = true;
    for (const l of S.lines) {
      const t = quick ? 1 : ease((now - l.t) / 260), glow = quick ? 0 : 1 - ease((now - l.t) / 900); if (t < 1 || glow > 0.01) moving = true;
      const [a, b, c, d] = l.q, x = (p, q) => (p[0] + (q[0] - p[0]) * t) * w, y = (p, q) => (p[1] + (q[1] - p[1]) * t) * h;
      g.beginPath(); g.moveTo(a[0] * w, a[1] * h); g.lineTo(x(a, b), y(a, b)); g.lineTo(x(d, c), y(d, c)); g.lineTo(d[0] * w, d[1] * h); g.closePath(); g.fillStyle = ink(0.92, (0.3 + 0.45 * glow) * out); g.fill();
    }
    const cur = batch && batch.list[batch.at];
    S.boxes.forEach((q, i) => {
      if (!q) return; const mine = cur && cur.shot === shotAt && cur.box === i, on = !batch || batch.list.length < 2 || mine, t = quick ? 1 : ease((now - S.at[i]) / 420); if (t < 1) moving = true;
      const P = q.map(([x, y]) => [x * w, y * h]), len = (u, v) => Math.hypot(v[0] - u[0], v[1] - u[1]), arm = Math.min(24, 0.22 * Math.min(len(P[0], P[1]), len(P[0], P[3]))) * t;
      g.strokeStyle = on ? ink(0.97, 0.95 * t) : ink(0.97, 0.4 * t); g.lineWidth = on ? 3 : 2; g.lineCap = g.lineJoin = 'round'; g.beginPath();
      for (let c = 0; c < 4; c++) { const p = P[c], u = P[(c + 3) % 4], v = P[(c + 1) % 4], to = (e) => { const L = len(p, e) || 1; return [p[0] + (e[0] - p[0]) * arm / L, p[1] + (e[1] - p[1]) * arm / L]; }, m = to(u), n = to(v); g.moveTo(...m); g.lineTo(...p); g.lineTo(...n); }
      g.stroke();
      const at = batch ? batch.list.findIndex((b) => b.shot === shotAt && b.box === i) : -1;
      if (at >= 0 && batch.list.length > 1) {
        const x = (P[0][0] + P[1][0]) / 2, y = Math.max(17, (P[0][1] + P[1][1]) / 2 + 4), ok = batch.list[at].saved;
        g.beginPath(); g.arc(x, y, 14 * t, 0, 7); g.fillStyle = on ? ink(0.96, 1) : ink(0.3, 0.85); g.fill();
        g.fillStyle = on ? ink(0.24, 1) : ink(0.95, 1); g.font = '600 15px "Public Sans", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; if (t > 0.6) g.fillText(ok ? '\u2713' : String(at + 1), x, y + 0.5);
      }
    });
    return moving;
  }
  const keepPainting = () => { cancelAnimationFrame(showing); const go = () => { showing = paintShot() || $('shot').classList.contains('scanning') ? requestAnimationFrame(go) : null; }; showing = requestAnimationFrame(go); };
  function showShot(i) {
    const S = shots[i]; if (!S) return; shotAt = i; const img = $('preview-img'); if (!S.url) S.url = URL.createObjectURL(S.file); if (img.src !== S.url) { img.src = S.url; img.onload = keepPainting; }
    $('preview').hidden = false; keepPainting();
  }
  if (window.ResizeObserver) new ResizeObserver(() => { if (shots.length) keepPainting(); }).observe($('shot'));
  // tap a receipt in the photo to work on it
  $('shot').addEventListener('click', (e) => {
    if (!batch || batch.list.length < 2) return; const r = $('shot').getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    const hit = batch.list.findIndex((b) => b.shot === shotAt && b.r.outline.every((p, i, q) => { const n = q[(i + 1) % 4]; return (n[0] - p[0]) * (y - p[1]) - (n[1] - p[1]) * (x - p[0]) >= 0; })); if (hit >= 0) goReceipt(hit);
  });
  // words from what's been bought before, so the reader can settle a smudged one the way you'd expect
  const knownWords = () => { const m = new Map(); for (const p of purchases) for (const w of String(p.item || '').toUpperCase().match(/[A-Z]{4,}/g) || []) m.set(w, (m.get(w) || 0) + 1); return new Set([...m].filter(([, n]) => n > 1).map(([w]) => w)); };
  // A long receipt taken in two photos: the halves belong together when their items add up to the total on the
  // second. Lines that show in both photos count once.
  function joinHalves(list) {
    for (const a of list.slice()) for (const b of list.slice()) {
      if (a.shot === b.shot || a.r.total != null || b.r.total == null || (b.r.sure && !b.r.items.some((x) => x.guess)) || !list.includes(a) || !list.includes(b)) continue;
      const A = a.r.items, B = b.r.items.filter((x) => !x.guess), alike = (x, y) => Math.abs(x.price - y.price) < 0.005;
      for (let k = 0; k <= Math.min(A.length, B.length); k++) {
        if (k && !A.slice(-k).every((x, j) => alike(x, B[j]))) continue;
        const items = A.concat(B.slice(k)); if (Math.abs(r2(sum(items, 'price') + b.r.tax) - b.r.total) > 0.015) continue;
        a.r = { ...a.r, items, tax: b.r.tax, total: b.r.total, sure: true, store: a.r.store || b.r.store, date: a.r.date || b.r.date, returnBy: a.r.returnBy || b.r.returnBy, returnDays: a.r.returnDays || b.r.returnDays };
        a.parts = [{ shot: a.shot, outline: a.r.outline }, { shot: b.shot, outline: b.r.outline }]; list.splice(list.indexOf(b), 1); break;
      }
    }
    return list;
  }
  async function readPhotos(files) {
    stopScan(); const mine = reading, st = $('scan-status'), bar = $('scan-meter'), many = files.length > 1;
    shots = files.map((f) => ({ file: f, url: null, lines: [], boxes: [], at: [], done: 0 })); batch = null; photo = files[0]; drawBatch(); showReview(false);
    $('preview').classList.remove('read'); $('scan').hidden = true; st.className = 'status'; bar.hidden = false; bar.firstElementChild.style.width = '0%';
    const found = [], fails = [], say = (t) => { st.textContent = t; };
    for (let i = 0; i < files.length; i++) {
      const S = shots[i], of = many ? ` Photo ${i + 1} of ${files.length}.` : ''; showShot(i); $('shot').classList.add('scanning'); keepPainting(); say('Looking for receipts\u2026' + of);
      const slow = setTimeout(() => { if (reading === mine && !S.boxes.length) say('Getting the reader ready. The first time takes a little longer.' + of); }, 2500);
      try {
        const res = await window.Scan.scan(files[i], { known: knownWords(), on: (e) => {
          if (reading !== mine || $('sheet-add').hidden) throw { code: 'stopped' };
          if (e.found) say((e.found > 1 ? `Found ${e.found} receipts. Reading them\u2026` : 'Reading\u2026') + of);
          if (e.box) { S.boxes[e.of] = e.box; S.at[e.of] = performance.now(); }
          if (e.line) { S.lines.push({ q: e.line, t: performance.now() }); bar.firstElementChild.style.width = `${Math.round((i + Math.min(1, e.done)) / files.length * 100)}%`; }
          if (e.again) say('Taking a closer look\u2026' + of);
        } });
        if (reading !== mine || $('sheet-add').hidden) return;
        const good = res.receipts.filter((r) => r.items.length); if (!good.length) throw { code: 'no_items' };
        S.boxes = good.map((r) => r.outline); S.at = S.boxes.map(() => performance.now() - 1e3); good.forEach((r, b) => found.push({ r, shot: i, box: b, form: null, saved: false }));
      } catch (e) { if (reading !== mine || $('sheet-add').hidden) { clearTimeout(slow); return; } fails.push(e && e.code ? e.code : 'error'); if (!e || !e.code) console.error('scan', e); }
      clearTimeout(slow); S.done = performance.now(); $('shot').classList.remove('scanning');
    }
    bar.hidden = true;
    if (!found.length) {
      const code = fails[0]; st.className = 'status err'; $('scan').hidden = false; keepPainting();
      say(code === 'ocr_load' ? "Couldn't load the reader. Check your connection and try again." : code === 'image_rejected' ? "That photo couldn't be opened. Try taking it again."
        : code === 'no_items' ? "Couldn't find any prices. Try a flat, well-lit photo, or type the items." : 'Something went wrong reading the photo. Try again, or type the items.');
      return;
    }
    haptic('success'); joinHalves(found); batch = { list: found, at: -1 }; $('preview').classList.add('read');
    goReceipt(0, true);
    const n = batch.list.length, r = found[0].r, k = r.items.length, one = k === 1, miss = fails.length ? ` ${plural(fails.length, 'photo')} had nothing Tilly could read.` : '';
    say((n > 1 ? `Found ${n} receipts. Check each one and add it.`
      : `Read ${plural(k, 'item')}` + (r.items.some((x) => x.guess) ? '. One price didn\u2019t read clearly, so Tilly worked it out from the total. Check that one.' : r.sure ? `. ${one ? 'It matches' : 'They add up to'} the printed total.` : r.total != null ? `, but ${one ? "it doesn't match" : "they don't add up to"} the printed total. Check the lines.` : `. There was no total to check against, so look ${one ? 'it' : 'them'} over.`)
        + (addMeta.return_by ? ` Return by ${fmtDate(addMeta.return_by)} is filled in.` : '')) + miss);
  }
  $('scan').addEventListener('click', () => { if (shots.length) readPhotos(shots.map((s) => s.file)); });

  // ---------- several receipts at once ----------
  const stash = () => ({ store: $('r-store').value, date: $('r-date').value, tax: $('r-tax').value, who: whoPicked ? addFor : null, split: addSplit, meta: addMeta, total: receiptTotal, info: scanInfo, touched: dateTouched, open: $('add-more').open,
    lines: [...$('lines').children].map((r) => ({ item: r.children[0].value, price: r.children[1].value, category: r.children[3].dataset.auto ? null : r.children[3].value, who: r.children[4] && r.children[4].dataset.set ? r.children[4].value : null, guess: r.classList.contains('guess') })) });
  function goReceipt(i, first) {
    if (!batch || !batch.list[i]) return; if (batch.at === i && !first) return;
    if (batch.at >= 0 && batch.list[batch.at] && !batch.list[batch.at].saved) batch.list[batch.at].form = stash();
    batch.at = i; const e = batch.list[i], r = e.r, f = e.form; photo = shots[e.shot] ? shots[e.shot].file : null;
    $('lines').replaceChildren(); whoPicked = !!(f && f.who); if (whoPicked) addFor = f.who;      // otherwise it's for whoever the last one was for
    if (f) {
      addMeta = f.meta; receiptTotal = f.total; scanInfo = f.info; dateTouched = f.touched; $('r-store').value = f.store; $('r-date').value = f.date; $('r-tax').value = f.tax;
      for (const l of f.lines) { addLine(l.item, l.price === '' ? '' : l.price, l.category, l.who); if (l.guess) markGuess(); }
      setSplit(f.split); drawAddMore(); $('add-more').open = f.open;
    } else {
      addMeta = { return_by: null, warranty_until: null, note: null, tags: [] }; dateTouched = false; $('r-store').value = r.store || ''; $('r-date').value = r.date || iso(new Date()); $('r-tax').value = (r.tax || 0).toFixed(2);
      for (const it of r.items) { addLine(it.item, it.price); if (it.guess) markGuess(); }
      receiptTotal = r.total; scanInfo = { date: !!r.date, store: !!r.store };
      const ret = r.returnBy || (r.returnDays ? addDays($('r-date').value, r.returnDays) : null); if (ret) addMeta.return_by = ret;      // printed on the receipt
      setSplit(false); drawAddMore(); $('add-more').open = !!ret;
    }
    $('save-status').textContent = ''; $('save-status').className = 'status';
    if (shotAt !== e.shot) showShot(e.shot); else keepPainting();
    drawBatch(); drawAddWho(); showReview(true);
  }
  const markGuess = () => { const l = $('lines').lastElementChild; if (l) { l.classList.add('guess'); l.append(h('span', { class: 'line-note', text: 'Worked out from the total. Check this price.' })); } };
  function drawBatch() {
    const box = $('batch'), on = batch && batch.list.length > 1; box.hidden = !on; $('batch-skip').hidden = !on; if (!on) { box.replaceChildren(); return; }
    box.replaceChildren(...batch.list.map((e, i) => h('button', { type: 'button', role: 'tab', class: 'batch-tab' + (e.saved ? ' saved' : ''), disabled: e.saved, 'aria-selected': String(i === batch.at), onclick: () => goReceipt(i) },
      h('span', { class: 'batch-n', 'aria-hidden': 'true' }, e.saved ? icon('check') : String(i + 1)), h('span', null, h('b', { text: (e.form ? e.form.store : e.r.store) || 'Receipt' }), h('small', { text: e.saved ? 'Added' : e.r.total != null ? fmtCur(e.r.total) : plural(e.r.items.length, 'item') })))));
    const sel = box.querySelector('[aria-selected="true"]'); if (sel) sel.scrollIntoView({ block: 'nearest', inline: 'center' });
  }
  // the next receipt still waiting, or -1
  const nextReceipt = () => { if (!batch) return -1; const n = batch.list.length; for (let k = 1; k <= n; k++) { const i = (batch.at + k) % n; if (i !== batch.at && !batch.list[i].saved) return i; } return -1; };
  $('batch-skip').addEventListener('click', () => {
    const next = nextReceipt(), gone = batch.at; if (next < 0) { closeSheets(); return; }
    goReceipt(next); batch.list.splice(gone, 1); if (batch.at > gone) batch.at--; drawBatch(); keepPainting(); updateSum();
  });
  // just the receipt, level, cut out of the photo it was in (or out of both, one under the other)
  async function cutPhoto(parts) {
    const cuts = await Promise.all(parts.map(async ({ file, outline }) => {
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; }), W = img.naturalWidth, H = img.naturalHeight, P = outline.map(([x, y]) => [x * W, y * H]);
        const w0 = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]), h0 = Math.hypot(P[3][0] - P[0][0], P[3][1] - P[0][1]), k = Math.min(1, 1600 / Math.max(w0, h0)), w = Math.max(1, Math.round(w0 * k)), hh = Math.max(1, Math.round(h0 * k));
        const a = (P[1][0] - P[0][0]) / w, b = (P[1][1] - P[0][1]) / w, c = (P[3][0] - P[0][0]) / hh, d = (P[3][1] - P[0][1]) / hh, D = a * d - b * c, cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.imageSmoothingQuality = 'high'; g.setTransform(d / D, -b / D, -c / D, a / D, (c * P[0][1] - d * P[0][0]) / D, (b * P[0][0] - a * P[0][1]) / D); g.drawImage(img, 0, 0); return cv;
      } finally { URL.revokeObjectURL(url); }
    }));
    let all = cuts[0];
    if (cuts.length > 1) { const w = Math.max(...cuts.map((c) => c.width)), hs = cuts.map((c) => Math.round(c.height * w / c.width)); all = document.createElement('canvas'); all.width = w; all.height = hs.reduce((x, y) => x + y, 0); const g = all.getContext('2d'); let y = 0; cuts.forEach((c, i) => { g.drawImage(c, 0, y, w, hs[i]); y += hs[i]; }); }
    return new Promise((res, rej) => all.toBlob((x) => (x ? res(x) : rej(new Error('no picture'))), 'image/jpeg', 0.82));
  }
  $('save').addEventListener('click', async () => {
    const lines = readLines().filter((l) => l.item && !isNaN(l.price));
    if (!addFor || !lines.length) return;
    const btn = $('save'), st = $('save-status'), entry = batch && batch.list[batch.at];
    btn.disabled = true; st.className = 'status'; st.textContent = 'Adding…';
    const date = $('r-date').value, who = profileById(addFor), before = budgetLevels(), wasEdit = !!editingSlip;
    const rid = (wasEdit && editingSlip.receipt) || newReceiptId();
    const rec = { profile_id: addFor, date, store: $('r-store').value.trim(), receipt: rid,
      items: lines.map((l) => ({ item: l.item, price: toUsd(l.price), category: l.category, profile_id: l.profile_id || addFor, feel: l.feel })), tax: toUsd(Number($('r-tax').value) || 0) };
    // a scan Tilly wasn't sure about goes on the to-check list
    let check = null;
    if (!wasEdit && scanInfo) {
      const codes = [], total = r2(lines.reduce((a, l) => a + l.price, 0) + (Number($('r-tax').value) || 0));
      if (!scanInfo.date && !dateTouched && date === iso(new Date())) codes.push('date');
      if (!scanInfo.store && !rec.store) codes.push('store');
      if (receiptTotal == null) codes.push('nototal');
      else if (Math.abs(total - receiptTotal) > 0.02) codes.push('total=' + toUsd(receiptTotal).toFixed(2));
      check = codes.join(',') || null;
    }
    const had = wasEdit && editingSlip.meta;
    const patch = { ...addMeta, tags: addMeta.tags.slice(), needs_check: check };
    const keep = !wasEdit && photo && $('keep-photo').checked;
    try {
      if (wasEdit) await db().replaceReceipt(editingSlip, rec); else await db().addReceipt(rec);
      if (had || patch.return_by || patch.warranty_until || patch.note || patch.tags.length || patch.needs_check) await db().setMeta(rid, patch);
      if (keep) { try { await photos.set(rid, entry ? await cutPhoto((entry.parts || [entry.r]).map((x) => ({ file: shots[x.shot != null ? x.shot : entry.shot].file, outline: x.outline }))).catch(() => shrinkPhoto(photo)) : await shrinkPhoto(photo)); } catch { toast("The receipt was saved, but its photo couldn't be kept on this device."); } }
      if (patch.return_by || patch.warranty_until) askAlertsPermission();
      if (entry) entry.saved = true;
      const next = nextReceipt(); if (next >= 0) { goReceipt(next); $('sheet-add').querySelector('.sheet').scrollTo({ top: 0, behavior: 'smooth' }); } else { closeSheets(); stopScan(); batch = null; }
      editingSlip = null;
      if (month !== 'all') month = date.slice(0, 7);
      await refresh(); if (batch) updateSum();
      const alert = date.slice(0, 7) === thisMonth() ? budgetAlert(before) : null;
      if (next < 0 || offline || check || alert) toast(offline ? `Saved on this device. It will sync when you're back online.` : (wasEdit ? 'Receipt updated.' : `Added ${plural(lines.length, 'item')} to ${addSplit ? listNames([...new Set(rec.items.map((i) => (profileById(i.profile_id) || {}).name))].filter(Boolean)) : who ? who.name : 'profile'}.`) + (check ? ' Tilly wasn\u2019t sure about part of the scan, so it\u2019s on your to-check list.' : '') + (alert ? ' ' + alert : ''));
      haptic('success');
      if (!wasEdit && next < 0) { afterReceiptSaved(); maybeAskReview(); }
    } catch { st.className = 'status err'; st.textContent = "Couldn't save the receipt. Check your connection and try again."; btn.disabled = false; }
  });


  // ---------- welcome (new accounts), what's new, support, legal pages ----------
  const WEL_NAMES = ['Me', 'Partner', 'Household', 'Kids', 'Business'];
  let welPicked = new Set(['Me']), welExtra = [];
  function drawWelcome() {
    const names = [...WEL_NAMES, ...welExtra];
    $('wel-who').replaceChildren(...names.map((n) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(welPicked.has(n)), onclick: () => {
      if (welPicked.has(n)) welPicked.delete(n);
      else if (!isPro() && welPicked.size >= FREE_PROFILES) { $('wel-err').textContent = `Free accounts have up to ${FREE_PROFILES} profiles. Pro has no limit.`; return; }
      else welPicked.add(n);
      $('wel-err').textContent = ''; drawWelcome();
    } }, welPicked.has(n) ? icon('check') : null, n)));
    $('wel-budget-label').textContent = `Monthly budget in ${CUR[cur()].code} (optional)`;
  }
  function maybeWelcome() {
    if (mode !== 'remote' || !loaded || profiles.length || !$('sheet-code').hidden || !$('sheet-welcome').hidden) return;
    if (ls.get('tilly-welcomed-' + userId())) return;
    // came from a family link: offer to join the family first
    if (ls.get(FAM_KEY) && !openSheetEls().length) { pendingFamily().then((shown) => { if (!shown) { ls.del(FAM_KEY); maybeWelcome(); } }); return; }
    welPicked = new Set(['Me']); welExtra = [];
    $('wel-budget').value = ''; $('wel-custom').value = ''; $('wel-err').textContent = '';
    drawWelcome(); openSheet('sheet-welcome');
  }
  function afterLoad() {
    if (mode !== 'remote') return;
    claimPendingInvite();
    if (IAP && !storeSynced && session && !session.offlineOnly) {
      storeSynced = true;
      syncStore(false).then((r) => { if (r.found) refresh(); }).catch(() => { storeSynced = false; });
    }
    if (ls.get(FAM_KEY) && profiles.length && !openSheetEls().length) { pendingFamily(); return; }
    loadFamily();
    if (!profiles.length) { if (!maybeTour()) maybeWelcome(); return; }
    if (maybeTour()) return;
    if (ls.get('tilly-seen-version') !== APP_VERSION) { ls.set('tilly-seen-version', APP_VERSION); if (!openSheetEls().length) openSheet('sheet-new'); }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || mode !== 'remote' || !loaded || $('app').hidden) return;
    if (Date.now() - lastLoadAt < 60e3 || openSheetEls().length || !$('tour').hidden) return;
    refresh(); loadFamily(true);
  });
  const finishWelcome = () => { ls.set('tilly-welcomed-' + userId(), '1'); ls.set('tilly-seen-version', APP_VERSION); $('sheet-welcome').hidden = true; };
  $('wel-add').addEventListener('click', () => {
    const v = $('wel-custom').value.trim().slice(0, 40); if (!v) return;
    const names = [...WEL_NAMES, ...welExtra], same = names.find((n) => n.toLowerCase() === v.toLowerCase());
    if (!same) welExtra.push(v);
    if (isPro() || welPicked.size < FREE_PROFILES) welPicked.add(same || v); else $('wel-err').textContent = `Free accounts have up to ${FREE_PROFILES} profiles. Pro has no limit.`;
    $('wel-custom').value = ''; drawWelcome();
  });
  $('wel-custom').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('wel-add').click(); } });
  $('wel-skip').addEventListener('click', () => { finishWelcome(); setTimeout(maybeTour, 350); });
  $('wel-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const names = [...WEL_NAMES, ...welExtra].filter((n) => welPicked.has(n)), v = Number($('wel-budget').value);
    if (!names.length) { $('wel-err').textContent = 'Pick at least one, or tap Skip for now.'; return; }
    $('wel-go').disabled = true;
    try {
      const used = new Set(profiles.map((p) => p.color));
      for (const n of names) { if (profiles.some((p) => p.name.toLowerCase() === n.toLowerCase())) continue; const color = COLORS.find((c) => !used.has(c)) || COLORS[0]; used.add(color); await db().addProfile(n, color); }
      if (v > 0) await db().saveBudget({ id: (budgets.find((b) => b.scope === 'total') || {}).id, scope: 'total', target: '', amount: toUsd(v) });
      finishWelcome(); await refresh();
      if ($('tour').hidden && !maybeTour()) toast("You're all set. Tap Add receipt to start.");
    } catch { $('wel-err').textContent = "Couldn't finish setting up. Check your connection and try again."; }
    $('wel-go').disabled = false;
  });

  function openSupport(topic) {
    if (mode !== 'remote') { toast(mode === 'demo' ? 'Create an account to contact support.' : 'Sign in to contact support.'); return; }
    $('sup-topic').value = topic || 'help'; $('sup-msg').value = '';
    $('sup-err').textContent = ''; $('sup-ok').textContent = '';
    $('sup-email').value = (session && session.user && session.user.email) || '';
    openSheet('sheet-support'); $('sup-msg').focus();
  }
  $('help-contact').addEventListener('click', () => openSupport());
  $('sup-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('sup-msg').value.trim(), email = $('sup-email').value.trim(), err = $('sup-err'), okEl = $('sup-ok'), btn = $('sup-send');
    err.textContent = ''; okEl.textContent = '';
    if (!msg) { err.textContent = 'Write a message first.'; return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Check the email address, or leave it empty.'; return; }
    btn.disabled = true;
    try {
      await remote.sendFeedback({ topic: $('sup-topic').value, message: msg.slice(0, 4000), reply_to: email || null, platform: PLATFORM, app_version: APP_VERSION });
      $('sup-msg').value = '';
      okEl.textContent = email ? `Sent. We'll reply to ${email}.` : 'Sent. Thank you!';
    } catch (x) {
      const m = String((x && (x.message || x.code)) || '');
      err.textContent = /too_many/.test(m) ? "You've sent a lot of messages today. Please try again tomorrow." : isNetErr(x) ? "You're offline. Connect to the internet and try again." : "Couldn't send your message. Try again.";
    }
    btn.disabled = false;
  });
  const DOCS = { terms: 'Terms of Service', privacy: 'Privacy Policy', licenses: 'Open-source licenses' };
  function openDoc(kind) {
    const k = DOCS[kind] ? kind : 'terms';
    $('doc-title').textContent = DOCS[k];
    openSheet('sheet-doc');
    const cs = getComputedStyle(document.documentElement);
    $('doc-frame').src = `${k}.html?embed=1&h=${parseFloat(cs.getPropertyValue('--h')) || 165}&k=${parseFloat(cs.getPropertyValue('--k')) || 1}${document.documentElement.dataset.theme === 'light' ? '&theme=light' : ''}`;
  }
  document.addEventListener('click', (e) => {
    const d = e.target.closest('[data-doc]'); if (d) { e.preventDefault(); openDoc(d.dataset.doc); return; }
    const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); openSheet(o.dataset.open); }
  });

  // ---------- sign in / sign up / demo ----------
  let authMode = ls.get('tilly-returning') ? 'in' : 'up';
  // sample numbers for the seals people see before they have any of their own
  const SAMPLE = { values: [412, 338, 268, 223, 171], counts: [9, 4, 12, 6, 3], days: [12, 40, 0, 88, 24, 60, 9, 0, 33, 71, 140, 18, 0, 52, 27, 0, 96, 44, 13, 0, 65, 210, 30, 0, 22, 58, 0, 81, 36, 15, 48] };
  const PEOPLE = { values: [731, 413, 268], counts: [8, 11, 5], days: SAMPLE.days };
  const authSeal = Engrave.create();
  function drawAuthMode() {
    $('mode-in').setAttribute('aria-selected', String(authMode === 'in'));
    $('mode-up').setAttribute('aria-selected', String(authMode === 'up'));
    $('auth-submit').textContent = authMode === 'in' ? 'Sign in' : 'Create account';
    $('password').autocomplete = authMode === 'in' ? 'current-password' : 'new-password';
    $('auth-err').textContent = '';
    $('forgot').hidden = authMode !== 'in';
    $('legal-line').hidden = authMode !== 'up';
  }
  $('mode-in').addEventListener('click', () => { authMode = 'in'; drawAuthMode(); });
  $('mode-up').addEventListener('click', () => { authMode = 'up'; drawAuthMode(); });
  function showAuth(m) {
    refInfo = null; storeSynced = false; fam = null; mfaInfo = null;
    const invited = !!ls.get(REF_KEY);
    if (invited && !m) m = 'up';
    if (m) authMode = m;
    $('auth-invite').hidden = !invited;
    drawAuthMode(); $('app').hidden = true; $('auth').hidden = false; closeSheets(); window.scrollTo(0, 0);
    month = null; applyAccent(); $('auth-month').textContent = MONTHS[new Date().getMonth()];
    paintLater($('auth-seal'), (cv) => authSeal.attach(cv).set(SAMPLE, 'draw'));
    $('help-tour').lastChild.textContent = 'Watch the intro';
  }
  function enterApp() {
    $('auth').hidden = true; $('app').hidden = false; $('demo-banner').hidden = mode !== 'demo';
    if (mode === 'remote' && !ls.get('tilly-first-use')) ls.set('tilly-first-use', String(Date.now()));
    // after any sign-in, not only when the app opens signed in, so the Face ID lock row shows up right away
    if (mode === 'remote' && BioP) bioCheck().then((b) => { if (b && tab === 'account' && !$('app').hidden) render(); });
    $('help-tour').lastChild.textContent = 'Take the tour';
    loaded = false; loadError = false; month = null; filterProfile = 'all'; whoRestored = false; heroShown = null; profiles = []; purchases = []; taxes = [];
    budgets = []; goals = []; subscriptions = []; ent = null; payments = null; planSeg = 'budgets'; insSeg = 'save'; setSeg = 'profiles'; showHiddenTips = false; coachLog = []; coachOn = null; coachWaiting = null;
    fam = null; famErr = false; famLoadedAt = 0; famPromise = null; mfaInfo = null;
    setTab(mode === 'demo' ? 'home' : location.hash.slice(1) || 'home');
    refresh();
  }
  $('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('email').value.trim(), password = $('password').value, err = $('auth-err'), btn = $('auth-submit');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Enter a valid email address.'; return; }
    if (password.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (!sb) { err.textContent = "Couldn't reach Tilly. Check your connection and reload."; return; }
    btn.disabled = true; err.textContent = '';
    const label = btn.textContent; btn.replaceChildren(h('span', { class: 'spin' }), authMode === 'in' ? 'Signing in…' : 'Creating your account…');
    let newCode = null;
    try {
      if (authMode === 'up') {
        const res = await fetch(ACCOUNT_FN, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'signup', email, password }) });
        const d = await res.json().catch(() => ({}));
        if (!res.ok) throw { code: d.error || 'server_error' };
        newCode = d.recovery_code || null;
      }
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw { code: /invalid/i.test(error.message) ? 'bad_login' : 'server_error' };
      session = data.session; mode = 'remote'; ls.set('tilly-returning', '1');
      if (authMode === 'up' && session && session.user) ls.set('tilly-tour-' + session.user.id, 'new');
      $('password').value = '';
      if (await needsSecondStep()) openMfa('challenge', () => enterApp());
      else { enterApp(); if (newCode) showCode(newCode); }
    } catch (x) {
      const code = x && x.code;
      err.textContent = code === 'email_taken' ? 'That email already has an account. Switch to Sign in.'
        : code === 'bad_login' ? "That email and password don't match."
        : code === 'weak_password' ? 'Use a password with at least 8 characters.'
        : code === 'bad_email' ? 'Enter a valid email address.'
        : "Something went wrong. Check your connection and try again.";
    }
    btn.disabled = false; btn.textContent = label;
  });
  let resetMode = 'email';
  function drawResetMode() {
    const code = resetMode === 'code';
    $('code-fields').hidden = !code;
    $('reset-intro').textContent = code ? 'Enter the recovery code you saved when you created your account. It looks like ABCD-EFGH-JKMN-PQRS.' : "We'll email you a link to choose a new password.";
    $('reset-submit').textContent = code ? 'Set new password' : 'Email me a reset link';
    $('reset-toggle').textContent = code ? 'Email me a link instead' : 'Use a recovery code instead';
    $('reset-err').textContent = ''; $('reset-ok').textContent = '';
  }
  $('reset-toggle').addEventListener('click', () => { resetMode = resetMode === 'code' ? 'email' : 'code'; drawResetMode(); (resetMode === 'code' ? $('reset-code') : $('reset-email')).focus(); });
  $('forgot').addEventListener('click', () => {
    resetMode = 'email'; drawResetMode();
    $('reset-email').value = $('email').value.trim(); $('reset-code').value = ''; $('reset-pass').value = '';
    openSheet('sheet-reset'); $('reset-email').focus();
  });
  $('reset-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('reset-email').value.trim(), err = $('reset-err'), okEl = $('reset-ok'), btn = $('reset-submit');
    err.textContent = ''; okEl.textContent = '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Enter the email for your account.'; return; }
    if (!sb) { err.textContent = "Couldn't reach Tilly. Check your connection and reload."; return; }
    if (resetMode === 'email') {
      btn.disabled = true;
      try {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: RESET_URL });
        if (error) throw error;
        okEl.textContent = `If ${email} has a Tilly account, a reset link is on its way. Open it on any device. It can take a minute, so check spam too.`;
      } catch (x) {
        const m = String((x && x.message) || '');
        err.textContent = /rate|too many|seconds/i.test(m) ? 'Too many reset emails. Wait a few minutes and try again.' : "Couldn't send the email right now. Try again, or use your recovery code.";
      }
      btn.disabled = false;
      return;
    }
    const code = $('reset-code').value.trim(), password = $('reset-pass').value;
    if (code.replace(/[^A-Za-z0-9]/g, '').length !== 16) { err.textContent = 'The recovery code has 16 letters and numbers.'; return; }
    if (password.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    btn.disabled = true;
    try {
      const d = await callAccount('reset_password', { email, code, password });
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw { code: 'server_error' };
      session = data.session; mode = 'remote'; ls.set('tilly-returning', '1');
      enterApp(); toast(d.mfa_off ? 'Password changed, and 2-step sign-in is off. Turn it back on in Settings.' : 'Password changed');
      if (d.recovery_code) showCode(d.recovery_code, 'Your password is changed and the old code is used up. Save this new code somewhere safe. It is shown only once.');
    } catch (x) {
      const c = x && x.code;
      err.textContent = c === 'bad_code' ? "That email and recovery code don't match." : c === 'locked' ? 'Too many tries. Wait 15 minutes and try again.' : c === 'weak_password' ? 'Use a password with at least 8 characters.' : "Something went wrong. Check your connection and try again.";
    }
    btn.disabled = false;
  });
  function openPasswordSheet(fromLink) {
    $('pw-title').textContent = fromLink ? 'Choose a new password' : 'Change password';
    $('pw-new').value = ''; $('pw-again').value = ''; $('pw-err').textContent = '';
    openSheet('sheet-password'); $('pw-new').focus();
  }
  $('pw-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('pw-new').value, b = $('pw-again').value, err = $('pw-err'), btn = $('pw-submit');
    if (a.length < 8) { err.textContent = 'Use a password with at least 8 characters.'; return; }
    if (a !== b) { err.textContent = "The two passwords don't match."; return; }
    btn.disabled = true; err.textContent = '';
    try {
      const { error } = await sb.auth.updateUser({ password: a });
      if (error) throw error;
      closeSheets(); toast('Password changed');
    } catch (x) { err.textContent = /different/i.test((x && x.message) || '') ? 'Pick a password different from your current one.' : "Couldn't change the password. Try again."; }
    btn.disabled = false;
  });
  $('try-demo').addEventListener('click', () => { seedDemo(); mode = 'demo'; enterApp(); });
  // on phones the plans sit behind a button, so the sign-in page stays short
  $('plans-open').addEventListener('click', () => { $('plans-body').replaceChildren($('plans').cloneNode(true)); $('plans-body').firstChild.removeAttribute('id'); openSheet('sheet-plans'); });

  // ---------- INTRO ----------
  // Four slides before the sign-in page, the first time Tilly opens. Swipe or tap Next; each slide's receipt prints out of the till.
  const introTrack = $('intro-track'), introSlides = [...introTrack.children], introDots = [...$('intro-dots').children];
  let introReplay = false, introFrame = 0;
  const introAt = () => Math.min(introSlides.length - 1, Math.max(0, Math.round(introTrack.scrollLeft / Math.max(1, introTrack.clientWidth))));
  const introOpen = () => !$('intro').hidden;
  function drawIntro() {
    const i = introAt(), last = i === introSlides.length - 1;
    introSlides.forEach((el, k) => {
      el.setAttribute('aria-hidden', String(k !== i));
      if (k !== i || el.classList.contains('on')) return;
      el.classList.add('on');
      const cv = el.querySelector('canvas[data-seal]');
      if (cv) paintLater(cv, () => Engrave.stamp(cv, { who: PEOPLE, save: { values: [18, 11, 7], counts: [3, 9, 5], days: new Array(18).fill(1) }, free: SAMPLE }[cv.dataset.seal], { how: 'draw', live: true }));
    });
    introDots.forEach((d, k) => d.setAttribute('aria-current', k === i ? 'step' : 'false'));
    const had = document.activeElement;
    $('intro-next').hidden = last;
    $('intro-cta').hidden = !last || introReplay;
    $('intro-done').hidden = !last || !introReplay;
    $('intro-skip').hidden = last;
    // Next turns into the last slide's buttons: keep the keyboard on the page
    if (had && (had.hidden || had.closest('[hidden]'))) (last ? (introReplay ? $('intro-done') : $('intro-up')) : $('intro-next')).focus({ preventScroll: true });
  }
  function goIntro(i) {
    const k = Math.min(introSlides.length - 1, Math.max(0, i));
    introTrack.scrollTo({ left: k * introTrack.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  introTrack.addEventListener('scroll', () => { cancelAnimationFrame(introFrame); introFrame = requestAnimationFrame(drawIntro); }, { passive: true });
  window.addEventListener('resize', () => { if (introOpen()) introTrack.scrollLeft = introAt() * introTrack.clientWidth; });
  function openIntro(replay) {
    introReplay = !!replay;
    closeSheets();
    introSlides.forEach((el) => el.classList.remove('on'));
    $('intro').hidden = false;
    document.documentElement.classList.add('intro-open');
    for (const el of [$('auth'), $('app')]) el.inert = true;
    introTrack.scrollLeft = 0;
    drawIntro();
    $('intro-next').focus({ preventScroll: true });
  }
  function closeIntro() {
    $('intro').hidden = true;
    document.documentElement.classList.remove('intro-open');
    for (const el of [$('auth'), $('app')]) el.inert = false;
    ls.set('tilly-intro', 'done');
  }
  // first launch only: not for someone who has signed in on this device before
  function maybeIntro() {
    if (ls.get('tilly-intro') || ls.get('tilly-returning')) return false;
    openIntro(false);
    return true;
  }
  $('intro-next').addEventListener('click', () => goIntro(introAt() + 1));
  introDots.forEach((d, k) => d.addEventListener('click', () => goIntro(k)));
  $('intro-skip').addEventListener('click', () => closeIntro());
  $('intro-done').addEventListener('click', () => closeIntro());
  $('intro-up').addEventListener('click', () => { closeIntro(); showAuth('up'); $('email').focus(); });
  $('intro-in').addEventListener('click', () => { closeIntro(); showAuth('in'); $('email').focus(); });
  $('intro-demo').addEventListener('click', () => { closeIntro(); seedDemo(); mode = 'demo'; enterApp(); });
  document.addEventListener('keydown', (e) => {
    if (!introOpen()) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'ArrowRight' && !e.altKey) { stop(); goIntro(introAt() + 1); }
    else if (e.key === 'ArrowLeft' && !e.altKey) { stop(); goIntro(introAt() - 1); }
    else if (e.key === 'Escape') { stop(); closeIntro(); }
    else if (e.key === 'Tab') {
      const f = [...$('intro').querySelectorAll('button')].filter((b) => !b.closest('[hidden]') && b.offsetWidth), i = f.indexOf(document.activeElement);
      if (i === -1 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  }, true);
  $('demo-signup').addEventListener('click', () => leaveDemo(true));
  function leaveDemo(signup) { mode = null; showAuth(signup ? 'up' : null); if (signup) $('email').focus(); }
  let signOutArmed = false;
  // Leaving this phone: its saved copy goes and so does every reminder Tilly set for this account, so the
  // next person to sign in never sees your returns or renewals. Deleting the account also removes its
  // receipt photos and settings from this device.
  async function leaveDevice(deleting) {
    const uid = userId();
    if (deleting) { try { for (const [rid] of await photos.mine()) await photos.del(rid); } catch {} }
    clearLocalCopy();
    let ids = []; try { ids = JSON.parse(ls.get(ALERT_IDS) || '[]'); } catch {}
    if (Notes) Notes.cancel({ notifications: [{ id: REMINDER_ID }, ...ids.map((id) => ({ id }))] }).catch(() => {});
    ls.del(ALERT_IDS);
    if (deleting && uid) { try { for (const k of Object.keys(localStorage)) if (k.includes(uid)) localStorage.removeItem(k); } catch {} }
  }
  async function signOut() {
    if (pendingCount > 0 && !signOutArmed) {
      signOutArmed = true; setTimeout(() => (signOutArmed = false), 6000);
      toast(`${plural(pendingCount, 'change')} hasn't synced yet. Go online first, or tap Sign out again to discard.`);
      return;
    }
    signOutArmed = false;
    await leaveDevice(false);
    try { await sb.auth.signOut({ scope: 'local' }); } catch {}
    session = null; mode = null; drawOffline(); showAuth('in');
  }

  // ---------- phone app: back button and coming back to the app ----------
  const AppPlugin = plugin('App');
  if (AppPlugin) {
    AppPlugin.addListener('backButton', () => {
      if (!$('tour').hidden) { endTour(false); return; }
      if (openSheetEls().length) { closeTop(); return; }
      if (introOpen()) { closeIntro(); return; }
      if (story) { closeStory(); return; }
      if ($('side').classList.contains('open')) { if (!menuBack()) closeMenu(); return; }
      if (popEl) { closePop(); return; }
      if (!$('app').hidden && tab !== 'home') { setTab('home'); return; }
      AppPlugin.exitApp();
    }).catch(() => {});
    AppPlugin.addListener('appStateChange', (st) => { if (st.isActive && mode === 'remote') backOnline(); }).catch(() => {});
    // tilly://pro/success from the page Stripe Checkout returns to
    AppPlugin.addListener('appUrlOpen', ({ url }) => {
      const m = /^tilly:\/\/pro\/(success|cancel)/.exec(url || '');
      if (!m) return;
      awaitingCheckout = false;
      if (Browser) Browser.close().catch(() => {});
      if (m[1] === 'success' && mode === 'remote') afterCheckout(); else toast('Checkout cancelled. You were not charged.');
    }).catch(() => {});
  }
  if (Browser) Browser.addListener('browserFinished', () => {
    if (!awaitingCheckout || mode !== 'remote') return;
    awaitingCheckout = false;
    refresh().then(() => { if (isPro()) toast('Welcome to Tilly Pro!'); });
  }).catch(() => {});
  // App Store / Google Play: purchases that finish later (Ask to Buy, pending payments, renewals)
  if (IAP) IAP.addListener('transactionUpdated', (t) => {
    if (mode === 'remote' && session && !session.offlineOnly && ourProduct(t)) sendPurchase(t, false).then(() => refresh()).catch(() => {});
  }).catch(() => {});

  // ---------- start ----------
  drawAuthMode();
  // keep exchange rates fresh when a non-dollar currency is picked
  if (prefs.currency !== '$') loadRates(false).then((ok) => { if (ok && !$('app').hidden) { heroShown = null; render(); } });
  (async () => {
    const q = new URLSearchParams(location.search);
    // an invite link (?ref=CODE): keep the code until the new account has signed in
    const refCode = (q.get('ref') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (refCode.length >= 5 && refCode.length <= 12) ls.set(REF_KEY, refCode);
    if (q.has('ref')) { q.delete('ref'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
    // a family link (?family=CODE): offer to join once signed in
    const famParam = (q.get('family') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (famParam.length === 10) ls.set(FAM_KEY, famParam);
    if (q.has('family')) { q.delete('family'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
    // this page opened in the phone app's checkout browser: send the person back to the app
    if (!NATIVE && q.get('from') === 'app' && q.get('pro')) {
      const ok = q.get('pro') === 'success';
      $('handoff-title').textContent = ok ? 'Payment done' : 'Checkout cancelled';
      $('handoff-text').textContent = ok ? 'Head back to the Tilly app. Pro turns on in a few seconds.' : "You weren't charged. Head back to the Tilly app whenever you're ready.";
      $('handoff-btn').href = 'tilly://pro/' + (ok ? 'success' : 'cancel');
      $('auth').hidden = true; $('app').hidden = true; $('handoff').hidden = false;
      return;
    }
    const fromResetLink = /type=recovery/.test(location.hash + location.search);
    let recovering = false;
    if (window.supabase && window.supabase.createClient) {
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'implicit', detectSessionInUrl: !NATIVE } });
      sb.auth.onAuthStateChange((evt, s) => {
        if (evt === 'PASSWORD_RECOVERY') recovering = true;
        if (mode !== 'remote') return;
        if (s) session = s;
        if (evt === 'SIGNED_OUT') { session = null; mode = null; showAuth('in'); }
      });
      try {
        const { data, error } = await sb.auth.getSession();
        session = data.session;
        // Offline with an expired sign-in: open the copy saved on this device instead of
        // the sign-in screen, and finish signing in once the connection is back.
        if (!session && (!navigator.onLine || (error && isNetErr(error)))) {
          const stored = readJSON('sb-uvbadnjcisuzgypzqyub-auth-token', null);
          const u = stored && (stored.user || (stored.currentSession && stored.currentSession.user));
          if (u && readJSON(`tilly-cache-${u.id}`, null)) session = { user: u, access_token: stored.access_token, offlineOnly: true };
        }
      } catch {}
      if (/access_token=|type=recovery/.test(location.hash)) history.replaceState(null, '', location.pathname + location.search);
    }
    if (session) {
      mode = 'remote';
      const open = () => { enterApp(); if (lockOn() && !recovering && !fromResetLink) showLock(true); if (recovering || fromResetLink) { openPasswordSheet(true); toast('Signed in from your reset link'); } };
      if (!session.offlineOnly && await needsSecondStep()) { showAuth('in'); openMfa('challenge', open); }
      else open();
    }
    else if (location.hash === '#demo') { seedDemo(); mode = 'demo'; enterApp(); }
    else {
      showAuth();
      if (fromResetLink) { $('auth-err').textContent = 'That reset link has expired or was already used. Request a new one.'; }
      else maybeIntro();
    }
    // back from Stripe Checkout
    const proParam = new URLSearchParams(location.search).get('pro');
    if (proParam) {
      history.replaceState(null, '', location.pathname + location.hash);
      if (proParam === 'success' && mode === 'remote') afterCheckout();
      else if (proParam === 'cancel') toast('Checkout cancelled. You were not charged.');
    }
  })();
  if (!NATIVE && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update()).catch(() => {});
})();
