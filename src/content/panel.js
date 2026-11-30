// ResumeFlow on-page UI: toast + review panel, isolated in a shadow root so page CSS can't break it.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans",sans-serif}',
    '.wrap{--bg:#ffffff;--fg:#111827;--muted:#6b7280;--line:#e5e7eb;--soft:#f3f4f6;--accent:#4f46e5;--accent-fg:#fff;--green:#16a34a;--amber:#d97706;--violet:#7c3aed;--cyan:#0891b2;--shadow:0 12px 40px rgba(0,0,0,.18)}',
    '@media (prefers-color-scheme: dark){.wrap{--bg:#17181c;--fg:#f3f4f6;--muted:#9ca3af;--line:#2d2f36;--soft:#22242a;--accent:#818cf8;--accent-fg:#0b0b10;--shadow:0 12px 40px rgba(0,0,0,.55)}}',
    '.toast{position:fixed;left:50%;top:16px;transform:translateX(-50%) translateY(-8px);opacity:0;transition:all .2s;background:var(--bg);color:var(--fg);border:1px solid var(--line);box-shadow:var(--shadow);border-radius:10px;padding:10px 14px;font-size:13px;max-width:min(520px,calc(100vw - 32px));z-index:2147483647;display:flex;gap:8px;align-items:center;pointer-events:none}',
    '.toast.show{opacity:1;transform:translateX(-50%) translateY(0)}',
    '.toast .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);flex:none}',
    '.toast.error .dot{background:#dc2626}.toast.success .dot{background:var(--green)}.toast.warn .dot{background:var(--amber)}',
    '.panel{position:fixed;right:16px;bottom:16px;width:min(380px,calc(100vw - 32px));max-height:min(70vh,620px);display:flex;flex-direction:column;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:14px;box-shadow:var(--shadow);z-index:2147483646;font-size:13px;overflow:hidden}',
    '.panel.min{max-height:none;width:auto}',
    '.panel.min .body,.panel.min .foot,.panel.min .tabs{display:none}',
    '.head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid var(--line)}',
    '.logo{width:22px;height:22px;border-radius:6px;background:var(--accent);color:var(--accent-fg);display:grid;place-items:center;font-weight:700;font-size:12px;flex:none}',
    '.title{font-weight:600;font-size:13px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.icon{border:0;background:transparent;color:var(--muted);cursor:pointer;width:28px;height:28px;border-radius:8px;font-size:15px;line-height:1}',
    '.icon:hover{background:var(--soft);color:var(--fg)}',
    '.stats{display:flex;gap:6px;flex-wrap:wrap;padding:8px 12px 0}',
    '.chip{font-size:11px;padding:2px 8px;border-radius:99px;background:var(--soft);color:var(--muted)}',
    '.chip b{color:var(--fg)}',
    '.tabs{display:flex;gap:4px;padding:8px 12px 0}',
    '.tab{border:1px solid var(--line);background:transparent;color:var(--muted);padding:4px 10px;border-radius:8px;cursor:pointer;font-size:12px}',
    '.tab.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}',
    '.body{overflow:auto;padding:6px 6px 8px;flex:1}',
    '.empty{color:var(--muted);padding:16px;text-align:center}',
    '.item{display:flex;gap:8px;align-items:flex-start;padding:8px 6px;border-radius:8px;cursor:pointer}',
    '.item:hover{background:var(--soft)}',
    '.bar{width:3px;align-self:stretch;border-radius:3px;flex:none;background:var(--green)}',
    '.bar.ai{background:var(--violet)}.bar.saved{background:var(--cyan)}.bar.manual{background:var(--amber)}.bar.undone{background:var(--line)}',
    '.txt{flex:1;min-width:0}',
    '.lbl{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.val{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.val.ph{color:var(--amber)}',
    '.src{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);margin-left:4px}',
    '.acts{display:flex;gap:2px;flex:none}',
    '.foot{display:flex;gap:8px;padding:10px 12px;border-top:1px solid var(--line);align-items:center}',
    '.btn{border:1px solid var(--line);background:var(--bg);color:var(--fg);padding:7px 10px;border-radius:9px;cursor:pointer;font-size:12px;font-weight:600}',
    '.btn:hover{background:var(--soft)}',
    '.btn.pri{background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}',
    '.btn:disabled{opacity:.5;cursor:default}',
    '.grow{flex:1}',
    '.note{font-size:11px;color:var(--muted);padding:4px 12px 0}'
  ].join('');

  var host = null, root = null, wrap = null, toastTimer = null;

  function ensureHost() {
    if (host && host.isConnected) return;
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
    if (!t) { t = el('div', 'toast'); t.appendChild(el('span', 'dot')); t.appendChild(el('span', 'msg')); wrap.appendChild(t); }
    t.className = 'toast ' + (type || 'info');
    t.querySelector('.msg').textContent = msg;
    requestAnimationFrame(function () { t.classList.add('show'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, ms || (type === 'error' ? 7000 : 3200));
  }

  var SRC_LABEL = { profile: 'profile', saved: 'saved answer', ai: 'AI', resume: 'resume file', manual: 'needs you', undone: 'undone' };

  // state: { items, stats, handlers:{fillAgain, saveAll, undo(item), save(item), focus(item), undoAll, close} }
  var current = null, tab = 'needs';
  function showPanel(state) {
    ensureHost();
    current = state;
    var needs = state.items.filter(function (i) { return i.source === 'manual'; }).length;
    if (!needs && tab === 'needs') tab = 'filled';
    render();
  }

  function render() {
    if (!current) return;
    var state = current, h = state.handlers;
    var old = root.querySelector('.panel');
    var minimized = old && old.classList.contains('min');
    if (old) old.remove();

    var p = el('div', 'panel' + (minimized ? ' min' : ''));
    var head = el('div', 'head');
    head.appendChild(el('div', 'logo', 'R'));
    var s = state.stats;
    head.appendChild(el('div', 'title', minimized ? 'ResumeFlow · ' + s.filled + ' filled' + (s.needs ? ' · ' + s.needs + ' need you' : '') : 'ResumeFlow — review'));
    var bMin = el('button', 'icon', minimized ? '▴' : '▾'); bMin.title = minimized ? 'Expand' : 'Minimise';
    bMin.onclick = function () { p.classList.toggle('min'); render(); };
    var bClose = el('button', 'icon', '✕'); bClose.title = 'Close (keeps filled values)';
    bClose.onclick = function () { h.close(); };
    head.appendChild(bMin); head.appendChild(bClose);
    p.appendChild(head);

    if (!minimized) {
      var stats = el('div', 'stats');
      [['Filled', s.filled], ['From saved answers', s.saved], ['By AI', s.ai], ['Need you', s.needs]].forEach(function (x) {
        if (x[1] || x[0] === 'Filled') { var c = el('span', 'chip'); c.appendChild(el('b', '', String(x[1]))); c.appendChild(document.createTextNode(' ' + x[0])); stats.appendChild(c); }
      });
      p.appendChild(stats);
      if (s.note) p.appendChild(el('div', 'note', s.note));

      var tabs = el('div', 'tabs');
      [['needs', 'Needs you (' + s.needs + ')'], ['filled', 'Filled (' + s.filled + ')']].forEach(function (t) {
        var b = el('button', 'tab' + (tab === t[0] ? ' on' : ''), t[1]);
        b.onclick = function () { tab = t[0]; render(); };
        tabs.appendChild(b);
      });
      p.appendChild(tabs);

      var body = el('div', 'body');
      var list = state.items.filter(function (i) { return tab === 'needs' ? i.source === 'manual' : i.source !== 'manual'; });
      if (!list.length) body.appendChild(el('div', 'empty', tab === 'needs' ? 'Nothing left — every detected field is filled. Review the page before submitting.' : 'Nothing filled yet.'));
      list.forEach(function (it) {
        var row = el('div', 'item');
        row.appendChild(el('div', 'bar ' + it.source));
        var txt = el('div', 'txt');
        var lb = el('div', 'lbl', it.label || '(unlabelled field)');
        lb.appendChild(el('span', 'src', '· ' + (SRC_LABEL[it.source] || it.source)));
        txt.appendChild(lb);
        txt.appendChild(el('div', 'val' + (it.source === 'manual' ? ' ph' : ''), it.source === 'manual' ? (it.hint || 'Fill this in on the page') : it.value));
        row.appendChild(txt);
        var acts = el('div', 'acts');
        if (it.canSave) {
          var sv = el('button', 'icon', '☆'); sv.title = 'Remember my answer to this question for next time';
          sv.onclick = function (e) { e.stopPropagation(); h.save(it).then(function (ok) { sv.textContent = ok ? '★' : '☆'; }); };
          acts.appendChild(sv);
        }
        if (it.canUndo && it.source !== 'manual' && it.source !== 'undone') {
          var un = el('button', 'icon', '↺'); un.title = 'Undo this field';
          un.onclick = function (e) { e.stopPropagation(); h.undo(it); };
          acts.appendChild(un);
        }
        row.appendChild(acts);
        row.onclick = function () { h.focus(it); };
        body.appendChild(row);
      });
      p.appendChild(body);

      var foot = el('div', 'foot');
      var again = el('button', 'btn pri', 'Fill again'); again.title = 'Re-scan (use after "Next" on multi-step forms)';
      again.onclick = function () { again.disabled = true; h.fillAgain(); };
      var save = el('button', 'btn', 'Save my answers'); save.title = 'Remember answers you typed for questions ResumeFlow could not answer';
      save.onclick = function () { save.disabled = true; h.saveAll().then(function (n) { save.textContent = n ? 'Saved ' + n : 'Nothing new'; setTimeout(function () { save.disabled = false; save.textContent = 'Save my answers'; }, 2000); }); };
      var undoAll = el('button', 'btn', 'Undo all');
      undoAll.onclick = function () { h.undoAll(); };
      foot.appendChild(again); foot.appendChild(save); foot.appendChild(el('div', 'grow')); foot.appendChild(undoAll);
      p.appendChild(foot);
    }
    wrap.appendChild(p);
  }

  function closePanel() {
    current = null;
    if (root) { var p = root.querySelector('.panel'); if (p) p.remove(); }
  }

  RF.ui = { toast: toast, showPanel: showPanel, refresh: render, closePanel: closePanel };
})(globalThis);
