// Runs before the page paints: puts back the accent color picked last time.
try { var a = localStorage.getItem('tilly-accent'); if (a && a !== 'gold' && a !== 'blue') document.documentElement.setAttribute('data-accent', a); } catch (e) {}
