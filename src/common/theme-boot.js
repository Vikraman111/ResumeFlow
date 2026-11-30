// Loaded in <head>: applies the last chosen theme before first paint (no light/dark flash).
(function () {
  try {
    var t = localStorage.getItem('rf-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage blocked — fall back to system theme */ }
})();
