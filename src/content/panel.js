// ResumeFlow on-page UI: toast + review panel, isolated in a shadow root so page CSS can't break it.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  var LIGHT = '--bg:#ffffff;--fg:#18202d;--fg2:#3b4555;--muted:#5d6879;--line:#dfe3ea;--soft:#f3f5f8;--accent:#2540c9;--accent-fg:#fff;--accent-soft:#e8ecfb;--leaf:#16794c;--marigold:#b86e00;--marigold-soft:#fdf2e0;--violet:#6a47d4;--teal:#0b7783;--shadow:0 18px 50px -12px rgba(24,32,45,.32),0 2px 6px rgba(24,32,45,.08);';
  var DARK = '--bg:#151a24;--fg:#e9edf4;--fg2:#c3cad6;--muted:#96a1b2;--line:#283041;--soft:#1d2330;--accent:#8099ff;--accent-fg:#0b1030;--accent-soft:#1b2448;--leaf:#45c98c;--marigold:#f0a63a;--marigold-soft:#2d2212;--violet:#a990ff;--teal:#43c4cf;--shadow:0 18px 50px -12px rgba(0,0,0,.75),0 2px 6px rgba(0,0,0,.4);';

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI Variable","Segoe UI",Roboto,"Noto Sans",sans-serif}',
    '.wrap{' + LIGHT + '}',
    '@media (prefers-color-scheme: dark){:host(:not([data-theme="light"])) .wrap{' + DARK + '}}',
    ':host([data-theme="dark"]) .wrap{' + DARK + '}',
    'button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}',
    '.toast{position:fixed;left:50%;top:16px;transform:translate(-50%,-8px);opacity:0;transition:opacity .18s,transform .18s;background:var(--fg);color:var(--bg);border-radius:99px;padding:9px 16px;font-size:13px;line-height:1.4;max-width:min(560px,calc(100vw - 32px));z-index:2147483647;pointer-events:none;box-shadow:var(--shadow)}',
    '.toast.show{opacity:1;transform:translate(-50%,0)}',
    '.toast.error{background:#b9312b;color:#fff}.toast.warn{background:var(--marigold);color:#1a1205}',
    '.panel{position:fixed;right:16px;bottom:16px;width:min(380px,calc(100vw - 32px));max-height:min(72vh,640px);display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow);z-index:2147483646;font-size:13px;line-height:1.45;overflow:hidden}',
    '.panel.min{max-height:none;width:auto}',
    '.panel.min .body,.panel.min .foot,.panel.min .tabs,.panel.min .summary{display:none}',
    '.head{display:flex;align-items:center;gap:9px;padding:11px 10px 11px 14px;cursor:move;user-select:none;touch-action:none}',
    '.head .icon{cursor:pointer}',
    '.logo{width:22px;height:22px;border-radius:6px;background:var(--accent);color:var(--accent-fg);display:grid;place-items:center;font-weight:800;font-size:12px;flex:none}',
    '.title{font-weight:650;font-size:14px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.icon{border:0;background:transparent;color:var(--muted);cursor:pointer;width:28px;height:28px;border-radius:7px;font-size:15px;line-height:1;display:grid;place-items:center}',
    '.icon:hover{background:var(--soft);color:var(--fg)}',
    '.summary{padding:0 14px 10px;color:var(--fg2)}',
    '.summary b{color:var(--leaf);font-weight:700}.summary .need{color:var(--marigold);font-weight:700}',
    '.note{color:var(--muted);font-size:12px;margin-top:3px}',
    '.junk{margin:0 12px 8px;padding:9px 10px;border:1px solid var(--line);border-radius:10px;background:var(--soft)}',
    '.junk-h{font-weight:650;font-size:13px}',
    '.junk-row{display:flex;align-items:center;gap:6px;padding:3px 0;border-top:1px solid var(--line);margin-top:5px}',
    '.junk-t{flex:1;min-width:0;display:flex;gap:6px;align-items:baseline}',
    '.junk-l{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12.5px}',
    '.junk-s{color:var(--muted);font-size:11.5px;flex:none}',
    '.junk .btn{margin-top:7px}',
    '.act{margin:0 12px 8px;font-size:12px;color:var(--fg2)}',
    '.act summary{cursor:pointer;color:var(--muted);padding:2px 0}',
    '.act-log{max-height:160px;overflow:auto;white-space:pre-wrap;word-break:break-word;background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:6px 8px;margin:6px 0;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--fg2)}',
    '.was{color:var(--muted);font-size:11.5px;text-decoration:line-through;text-decoration-color:color-mix(in srgb,var(--muted) 60%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.watch{display:flex;align-items:center;gap:6px;color:var(--muted);font-size:12px;margin-top:4px}',
    '.watch i{width:6px;height:6px;border-radius:50%;background:var(--leaf);display:inline-block}',
    '.tabs{display:flex;gap:2px;padding:0 10px;border-bottom:1px solid var(--line)}',
    '.tab{border:0;background:transparent;color:var(--muted);padding:8px 8px 9px;cursor:pointer;font-size:13px;font-weight:600;border-bottom:2px solid transparent;margin-bottom:-1px}',
    '.tab.on{color:var(--fg);border-bottom-color:var(--accent)}',
    '.body{overflow:auto;padding:4px 6px 6px;flex:1}',
    '.empty{color:var(--muted);padding:18px 12px;text-align:center}',
    '.item{display:flex;gap:10px;align-items:center;padding:8px;border-radius:8px;cursor:pointer}',
    '.item:hover{background:var(--soft)}',
    '.bar{width:3px;align-self:stretch;border-radius:3px;flex:none;background:var(--leaf)}',
    '.bar.ai{background:var(--violet)}.bar.saved{background:var(--teal)}.bar.manual{background:var(--marigold)}.bar.undone{background:var(--line)}',
    '.txt{flex:1;min-width:0}',
    '.lbl{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.val{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.val.ph{color:var(--marigold)}',
    '.src{font-size:11px;font-weight:600;flex:none;color:var(--muted)}',
    '.src.ai{color:var(--violet)}.src.saved{color:var(--teal)}.src.manual{color:var(--marigold)}',
    '.acts{display:flex;gap:0;flex:none}',
    '.foot{display:flex;gap:4px;padding:10px;border-top:1px solid var(--line);align-items:center}',
    '.btn{border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:6px 11px;border-radius:8px;cursor:pointer;font-size:12.5px;font-weight:600}',
    '.btn:hover{background:var(--soft)}',
    '.btn.pri{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}',
    '.btn.pri:hover{filter:brightness(1.07)}',
    '.btn.link{border-color:transparent;background:transparent;color:var(--muted);padding:6px 6px}',
    '.btn.link:hover{color:var(--fg);background:var(--soft)}',
    '.btn:disabled{opacity:.5;cursor:default}',
    '.grow{flex:1}',
    '@media (prefers-reduced-motion: reduce){.toast{transition:none}}'
  ].join('');

  var host = null, root = null, wrap = null, toastTimer = null;

  function ensureHost() {
    if (host && host.isConnected) { applyTheme(); return; }
    host = document.getElementById(RF.dom.HOST_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = RF.dom.HOST_ID;
      (document.body || document.documentElement).appendChild(host);
    }
    root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    while (root.firstChild) root.removeChild(root.firstChild);
    var style = document.createElement('style');
    style.textContent = CSS;
    wrap = document.createElement('div');
    wrap.className = 'wrap';
    root.appendChild(style);
    root.appendChild(wrap);
    applyTheme();
  }
  function applyTheme() {
    var t = RF.state && RF.state.data && RF.state.data.settings && RF.state.data.settings.ui && RF.state.data.settings.ui.theme;
    if (t === 'light' || t === 'dark') host.setAttribute('data-theme', t); else host.removeAttribute('data-theme');
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function toast(msg, type, ms) {
    ensureHost();
    var t = root.querySelector('.toast');
    if (!t) { t = el('div', 'toast'); t.setAttribute('role', 'status'); wrap.appendChild(t); }
    t.className = 'toast ' + (type || 'info');
    t.textContent = msg;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || (type === 'error' ? 7000 : 3200));
  }

  var SRC_LABEL = { profile: 'Profile', saved: 'Saved answer', ai: 'AI', resume: 'Resume', manual: 'Needs you', undone: 'Undone' };

  // state: { items, stats, handlers:{fillAgain, saveAll, undo(item), save(item), focus(item), undoAll, report, close} }
  var current = null, tab = 'needs';
  // Where the panel sits: bottom-right by default, the other side when it covers the field you are
  // in, or wherever it was dragged to.
  var side = 'right', pos = null, focusHooked = false;
  function place(p) {
    p.style.top = p.style.left = p.style.right = p.style.bottom = '';
    if (pos) {
      var w = p.offsetWidth || 380, hgt = p.offsetHeight || 200;
      var x = Math.max(8, Math.min(pos.x, innerWidth - w - 8)), y = Math.max(8, Math.min(pos.y, innerHeight - hgt - 8));
      p.style.left = x + 'px'; p.style.top = y + 'px'; p.style.right = 'auto'; p.style.bottom = 'auto';
    } else if (side === 'left') { p.style.left = '16px'; p.style.right = 'auto'; }
  }
  function makeDraggable(p, head) {
    head.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 || e.target.closest('button')) return;
      var r = p.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      var move = function (ev) { pos = { x: ev.clientX - dx, y: ev.clientY - dy }; place(p); };
      var up = function () { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); head.removeEventListener('pointercancel', up); };
      head.addEventListener('pointermove', move); head.addEventListener('pointerup', up); head.addEventListener('pointercancel', up);
      e.preventDefault();
    });
  }
  function hookFocus() {
    if (focusHooked) return;
    focusHooked = true;
    document.addEventListener('focusin', function (e) {
      var p = root && root.querySelector('.panel');
      var t = e.target;
      if (!p || !t || !t.getBoundingClientRect || t.id === RF.dom.HOST_ID) return;
      var a = t.getBoundingClientRect(), b = p.getBoundingClientRect();
      var overlap = a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
      if (!overlap) return;
      pos = null;
      side = (a.left + a.right) / 2 > innerWidth / 2 ? 'left' : 'right';
      place(p);
    }, true);
    addEventListener('resize', function () { var p = root && root.querySelector('.panel'); if (p) place(p); });
  }
  function showPanel(state) {
    ensureHost();
    current = state;
    var needs = state.items.filter(function (i) { return i.source === 'manual'; }).length;
    if (!needs && tab === 'needs') tab = 'filled';
    if (needs && tab === 'filled' && state.stats.needs && !state.keepTab) tab = 'needs';
    render();
  }

  function render() {
    if (!current) return;
    var state = current, h = state.handlers, s = state.stats;
    var old = root.querySelector('.panel');
    var minimized = old && old.classList.contains('min');
    if (old) old.remove();

    var p = el('div', 'panel' + (minimized ? ' min' : ''));
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'ResumeFlow review');
    var head = el('div', 'head');
    head.appendChild(el('div', 'logo', 'R'));
    head.appendChild(el('div', 'title', minimized ? s.filled + ' filled' + (s.needs ? ', ' + s.needs + ' need you' : '') : 'Review before you submit'));
    var bMin = el('button', 'icon', minimized ? '▴' : '▾');
    bMin.title = minimized ? 'Expand' : 'Minimise'; bMin.setAttribute('aria-label', bMin.title);
    bMin.onclick = function () { p.classList.toggle('min'); render(); };
    var bClose = el('button', 'icon', '✕');
    bClose.title = 'Close panel (filled values stay)'; bClose.setAttribute('aria-label', bClose.title);
    bClose.onclick = function () { h.close(); };
    head.appendChild(bMin); head.appendChild(bClose);
    p.appendChild(head);
    makeDraggable(p, head);
    hookFocus();

    if (!minimized) {
      var sum = el('div', 'summary');
      sum.appendChild(el('b', '', String(s.filled)));
      sum.appendChild(document.createTextNode(' filled'));
      var extra = [];
      if (s.saved) extra.push(s.saved + ' from saved answers');
      if (s.ai) extra.push(s.ai + ' by AI');
      if (extra.length) sum.appendChild(document.createTextNode(' (' + extra.join(', ') + ')'));
      if (s.needs) { sum.appendChild(document.createTextNode(', ')); sum.appendChild(el('span', 'need', String(s.needs))); sum.appendChild(document.createTextNode(' need you')); }
      if (s.note) sum.appendChild(el('div', 'note', s.note));
      if (s.auto) { var w = el('div', 'watch'); w.appendChild(el('i')); w.appendChild(document.createTextNode('New steps of this form fill automatically')); sum.appendChild(w); }
      p.appendChild(sum);

      // entries the site imported that are empty or half-filled and not in the profile (Oracle tiles)
      if (state.junk && state.junk.length) {
        var jb = el('div', 'junk');
        jb.appendChild(el('div', 'junk-h', 'Extra entries the site imported (' + state.junk.length + ')'));
        jb.appendChild(el('div', 'note', 'Empty or half-filled, and not in your profile. Removing them can’t be undone.'));
        state.junk.forEach(function (j) {
          var r = el('div', 'junk-row');
          var t = el('div', 'junk-t');
          t.appendChild(el('span', 'junk-l', j.label));
          t.appendChild(el('span', 'junk-s', j.section));
          r.appendChild(t);
          var x = el('button', 'icon', '✕');
          x.title = 'Remove this entry from the application'; x.setAttribute('aria-label', x.title + ': ' + j.label);
          x.onclick = function () { x.disabled = true; h.removeJunk({ fam: j.fam, label: j.label }); };
          r.appendChild(x);
          jb.appendChild(r);
        });
        if (state.junk.length > 1) {
          var all = el('button', 'btn', 'Remove all ' + state.junk.length);
          all.onclick = function () { all.disabled = true; all.textContent = 'Removing…'; h.removeJunk('all'); };
          jb.appendChild(all);
        }
        p.appendChild(jb);
      }

      // what ResumeFlow did on this page, step by step (Copy to share it)
      if (state.activity && state.activity.length) {
        var act = el('details', 'act');
        act.appendChild(el('summary', '', 'What ResumeFlow did (' + state.activity.length + ' steps)'));
        var pre = el('pre', 'act-log', state.activity.join('\n'));
        act.appendChild(pre);
        var cp = el('button', 'btn', 'Copy');
        cp.onclick = function () {
          var txt = state.activity.join('\n');
          var done = function () { cp.textContent = 'Copied'; setTimeout(function () { cp.textContent = 'Copy'; }, 1500); };
          try { navigator.clipboard.writeText(txt).then(done, function () { var r = document.createRange(); r.selectNodeContents(pre); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); cp.textContent = 'Selected: press ⌘C'; }); } catch (e) { /* select fallback below */ }
        };
        act.appendChild(cp);
        p.appendChild(act);
      }

      var tabs = el('div', 'tabs');
      tabs.setAttribute('role', 'tablist');
      [['needs', 'Needs you (' + s.needs + ')'], ['filled', 'Filled (' + s.filled + ')']].forEach(function (t) {
        var b = el('button', 'tab' + (tab === t[0] ? ' on' : ''), t[1]);
        b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(tab === t[0]));
        b.onclick = function () { tab = t[0]; state.keepTab = true; render(); };
        tabs.appendChild(b);
      });
      p.appendChild(tabs);

      var body = el('div', 'body');
      var list = state.items.filter(function (i) { return tab === 'needs' ? i.source === 'manual' : i.source !== 'manual'; });
      if (!list.length) body.appendChild(el('div', 'empty', tab === 'needs' ? 'Nothing left for you here. Check the page, then submit on the site.' : 'Nothing filled yet.'));
      list.forEach(function (it) {
        var row = el('div', 'item');
        row.setAttribute('tabindex', '0');
        row.appendChild(el('div', 'bar ' + it.source));
        var txt = el('div', 'txt');
        txt.appendChild(el('div', 'lbl', it.label || 'Unlabelled field'));
        txt.appendChild(el('div', 'val' + (it.source === 'manual' ? ' ph' : ''), it.source === 'manual' ? (it.hint || 'Fill this in on the page') : it.value));
        if (it.was) txt.appendChild(el('div', 'was', 'was “' + it.was + '” on the page'));
        row.appendChild(txt);
        if (it.source !== 'manual') row.appendChild(el('span', 'src ' + it.source, SRC_LABEL[it.source] || it.source));
        var acts = el('div', 'acts');
        if (it.canSave) {
          var sv = el('button', 'icon', '☆');
          sv.title = 'Remember this answer for similar questions'; sv.setAttribute('aria-label', sv.title);
          sv.onclick = function (e) { e.stopPropagation(); h.save(it).then(function (ok) { if (ok) { sv.textContent = '★'; sv.title = 'Saved'; } }); };
          acts.appendChild(sv);
        }
        if (it.canUndo && it.source !== 'manual' && it.source !== 'undone') {
          var un = el('button', 'icon', '↺');
          un.title = 'Undo this field'; un.setAttribute('aria-label', 'Undo ' + (it.label || 'field'));
          un.onclick = function (e) { e.stopPropagation(); h.undo(it); };
          acts.appendChild(un);
        }
        row.appendChild(acts);
        row.onclick = function () { h.focus(it); };
        row.onkeydown = function (e) { if (e.key === 'Enter') h.focus(it); };
        body.appendChild(row);
      });
      p.appendChild(body);

      var foot = el('div', 'foot');
      var again = el('button', 'btn pri', 'Fill again');
      again.title = 'Look for new fields, for example after pressing Next on the site';
      again.onclick = function () { again.disabled = true; h.fillAgain(); };
      var save = el('button', 'btn', 'Save answers');
      save.title = 'Remember what you typed for questions ResumeFlow could not answer';
      save.onclick = function () { save.disabled = true; h.saveAll().then(function (n) { save.textContent = n ? 'Saved ' + n : 'Nothing to save'; setTimeout(function () { save.disabled = false; save.textContent = 'Save answers'; }, 2000); }); };
      var rep = el('button', 'btn link', 'Report form');
      rep.title = 'Save this form\'s field labels (not your answers) to improve ResumeFlow';
      rep.onclick = function () { rep.disabled = true; h.report().then(function () { rep.textContent = 'Reported'; }); };
      var undoAll = el('button', 'btn link', 'Undo all');
      undoAll.onclick = function () { h.undoAll(); };
      foot.appendChild(again); foot.appendChild(save); foot.appendChild(el('div', 'grow')); foot.appendChild(undoAll); foot.appendChild(rep);
      p.appendChild(foot);
    }
    wrap.appendChild(p);
    place(p);
  }

  function closePanel() {
    current = null;
    if (root) { var p = root.querySelector('.panel'); if (p) p.remove(); }
  }

  RF.ui = { toast: toast, showPanel: showPanel, refresh: render, closePanel: closePanel };
})(globalThis);
