// Theme switch (System / Light / Dark) shared by the popup and the settings page.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};
  var NS = 'http://www.w3.org/2000/svg';

  var ICONS = {
    system: ['M3 5.5A1.5 1.5 0 0 1 4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 15.5z', 'M8 20h8', 'M12 17v3'],
    light: ['M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
    dark: ['M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z']
  };

  function icon(name) {
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    (ICONS[name] || []).forEach(function (d) {
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    });
    return svg;
  }

  // Renders the switch into `host`. compact = icons only (popup).
  function mount(host, settings, opts) {
    opts = opts || {};
    var current = (settings.ui && settings.ui.theme) || 'system';
    RF.profile.applyTheme(current);
    activeSettings = settings;
    var seg = document.createElement('div');
    seg.className = 'seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Colour theme');
    [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-theme-choice', t[0]);
      b.setAttribute('aria-pressed', String(current === t[0]));
      b.title = t[1] + ' theme';
      b.appendChild(icon(t[0]));
      if (!opts.compact) b.appendChild(document.createTextNode(t[1]));
      else b.setAttribute('aria-label', t[1] + ' theme');
      b.addEventListener('click', async function () {
        current = t[0];
        seg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        RF.profile.applyTheme(current);
        remember(current);
        var data = await RF.profile.loadAll();
        data.settings.ui = Object.assign({}, data.settings.ui, { theme: current });
        await RF.profile.saveSettings(data.settings);
        if (opts.onChange) opts.onChange(current);
      });
      seg.appendChild(b);
    });
    host.textContent = '';
    host.appendChild(seg);
    activeSeg = seg;
    // keep popup + settings in sync when changed elsewhere (one listener per page)
    if (!listening) {
      listening = true;
      RF.api.storage.onChanged.addListener(function (changes) {
        var s = changes.settings3 && changes.settings3.newValue;
        var th = s && s.ui && s.ui.theme;
        if (!th) return;
        RF.profile.applyTheme(th);
        remember(th);
        if (activeSeg) activeSeg.querySelectorAll('button').forEach(function (x) { x.setAttribute('aria-pressed', String(x.getAttribute('data-theme-choice') === th)); });
      });
    }
  }
  var listening = false, activeSeg = null, activeSettings = null;
  // The page that mounted the switch keeps its own copy of the settings and saves all of it when
  // something else changes (a fill toggle, AI Save). Keep the theme in that copy current, or that
  // save writes the old theme back and the page flips from dark to light.
  function remember(theme) {
    if (activeSettings) activeSettings.ui = Object.assign({}, activeSettings.ui, { theme: theme });
  }

  RF.theme = { mount: mount, icon: icon };
})(globalThis);
