// Runs before the page paints, so the right colors are there from the first frame.
// The month's ink (or the one picked with Pro). app.js keeps the same table.
try {
  var INKS = [[255, 58], [14, 78], [138, 52], [320, 82], [108, 195], [205, 42], [272, 28], [85, 20], [232, 72], [46, 95], [300, 58], [165, 62]];
  var PICK = { emerald: [165, 62], coral: [28, 85], violet: [300, 80], lagoon: [205, 45], rose: [0, 80], graphite: [250, 80, .18] };
  var a = localStorage.getItem('tilly-accent'), i = PICK[a] || INKS[new Date().getMonth()], r = document.documentElement;
  r.style.setProperty('--h', i[0]); r.style.setProperty('--h2', i[1]); r.style.setProperty('--k', i[2] || 1);
} catch (e) {}
// and the theme: light, dark, or following the phone
try { var t = localStorage.getItem('tilly-theme'); if (t === 'light' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches)) document.documentElement.setAttribute('data-theme', 'light'); } catch (e) {}
