// Runs before the page paints: puts back the accent color picked last time.
try { var a = localStorage.getItem('tilly-accent'); if (a && a !== 'gold' && a !== 'blue') document.documentElement.setAttribute('data-accent', a); } catch (e) {}
// and the theme: light, dark, or following the phone
try { var t = localStorage.getItem('tilly-theme'); if (t === 'light' || (t === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches)) document.documentElement.setAttribute('data-theme', 'light'); } catch (e) {}
