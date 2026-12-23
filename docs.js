// The legal pages open on their own or inside the app. boot.js has already set the ink and the theme;
// inside the app they wear whatever the page behind them is wearing.
(function () {
  var r = document.documentElement, q;
  try { q = new URLSearchParams(location.search); } catch (e) { return; }
  if (q.get('embed')) {
    r.classList.add('embed');
    if (q.get('theme') === 'light') r.setAttribute('data-theme', 'light'); else r.removeAttribute('data-theme');
    ['h', 'k'].forEach(function (n) { var v = parseFloat(q.get(n)); if (isFinite(v)) r.style.setProperty('--' + n, v); });
  }
})();
