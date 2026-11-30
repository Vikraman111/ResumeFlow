(function () {
  'use strict';
  var RF = globalThis.RF, api = RF.api;
  var $ = function (id) { return document.getElementById(id); };

  function openSettings(hash) {
    var url = api.runtime.getURL('options/options.html') + (hash ? '#' + hash : '');
    api.tabs.create({ url: url });
    window.close();
  }

  async function activeTab() {
    var tabs = await api.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0];
  }

  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  // parts: strings or DOM nodes
  function showResult(parts, isError) {
    var r = $('result');
    r.hidden = false;
    r.className = 'result' + (isError ? ' error' : '');
    r.textContent = '';
    (Array.isArray(parts) ? parts : [parts]).forEach(function (p) { r.appendChild(typeof p === 'string' ? document.createTextNode(p) : p); });
  }

  async function render() {
    var data = await RF.profile.loadAll();
    var p = data.profile;
    var name = RF.profile.fullName(p);
    $('name').textContent = name || 'No profile yet';
    $('email').textContent = p.contact.email || 'Add your details in Settings';
    $('avatar').textContent = name ? name.split(' ').map(function (w) { return w[0]; }).slice(0, 2).join('').toUpperCase() : '?';
    var c = RF.profile.completeness(p);
    $('meter').style.width = c.percent + '%';
    $('meter-txt').textContent = 'Profile ' + c.percent + '% complete';
    $('complete').textContent = c.percent >= 100 ? 'Edit profile →' : 'Complete profile →';
    $('missing').textContent = c.missing.length ? 'Missing: ' + c.missing.slice(0, 3).join(', ') + (c.missing.length > 3 ? ' +' + (c.missing.length - 3) + ' more' : '') : '';

    var cfg = RF.providers.resolve(data.settings.ai);
    var aiTxt;
    if (cfg.kind === 'none') aiTxt = 'Off — fills from your profile and saved answers only';
    else if (!RF.providers.isReady(cfg)) aiTxt = cfg.name.replace(/\s*\(.*\)/, '') + ' — not set up yet';
    else if (!data.settings.fill.useAI) aiTxt = 'Paused in settings';
    else aiTxt = cfg.name.replace(/\s*\(.*\)/, '') + ' · ' + cfg.model;
    $('ai-status').textContent = aiTxt;
    $('answers-count').textContent = data.answers.length ? data.answers.length + ' saved answer' + (data.answers.length > 1 ? 's' : '') : '';

    try {
      var cmds = await api.commands.getAll();
      var f = cmds.filter(function (x) { return x.name === 'fill-form'; })[0];
      $('shortcut').textContent = f && f.shortcut ? 'Shortcut: ' + f.shortcut : '';
    } catch (e) { /* ignore */ }

    try {
      var has = await api.permissions.contains({ origins: ['<all_urls>'] });
      $('perm').hidden = has;
    } catch (e) { $('perm').hidden = true; }
  }

  async function fill() {
    var btn = $('fill');
    btn.disabled = true; btn.classList.add('busy');
    $('fill-txt').textContent = 'Filling…';
    $('result').hidden = true;
    try {
      var tab = await activeTab();
      if (!tab) throw new Error('No active tab.');
      var res = await api.runtime.sendMessage({ type: 'RF_FILL_TAB', tabId: tab.id });
      if (!res) throw new Error('No response from the extension. Try reloading it.');
      if (res.error) throw new Error(res.error);
      if (res.busy) { showResult('Already filling this page — check the panel on the page.'); return; }
      if (!res.fields) { showResult('No form fields found on this page. Open the application form (you may need to click Apply first).'); return; }
      var chips = node('div', 'chips');
      [['Filled', res.filled], ['From saved answers', res.saved], ['By AI', res.ai], ['Need you', res.needs], ['Kept existing', res.skippedExisting]]
        .filter(function (x) { return x[1] || x[0] === 'Filled'; })
        .forEach(function (x) { var c = node('span', 'chip'); c.appendChild(node('b', '', String(x[1]))); c.appendChild(document.createTextNode(' ' + x[0])); chips.appendChild(c); });
      var parts = [res.needs ? 'Review the highlighted fields on the page before submitting.' : 'Done — review the page before submitting.'];
      if (res.aiError) parts.push(node('div', 'ai-err', 'AI: ' + res.aiError));
      parts.push(chips);
      showResult(parts);
    } catch (e) {
      showResult(e.message || String(e), true);
    } finally {
      btn.disabled = false; btn.classList.remove('busy');
      $('fill-txt').textContent = 'Autofill this page';
    }
  }

  document.addEventListener('DOMContentLoaded', function () {
    render();
    $('fill').addEventListener('click', fill);
    $('open-settings').addEventListener('click', function () { openSettings(); });
    $('complete').addEventListener('click', function (e) { e.preventDefault(); openSettings('profile'); });
    $('ai-change').addEventListener('click', function (e) { e.preventDefault(); openSettings('ai'); });
    $('clear').addEventListener('click', async function (e) {
      e.preventDefault();
      var tab = await activeTab();
      if (tab) await api.runtime.sendMessage({ type: 'RF_CLEAR_TAB', tabId: tab.id });
      $('result').hidden = true;
    });
    $('grant').addEventListener('click', function () {
      api.permissions.request({ origins: ['<all_urls>'] }).then(function (ok) { if (ok) $('perm').hidden = true; });
    });
  });
})();
