(function () {
  'use strict';
  var RF = globalThis.RF, api = RF.api;
  var $ = function (id) { return document.getElementById(id); };

  function openSettings(hash) {
    api.tabs.create({ url: api.runtime.getURL('options/options.html') + (hash ? '#' + hash : '') });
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
    RF.theme.mount($('theme'), data.settings, { compact: true });
    var p = data.profile;
    var name = RF.profile.fullName(p);
    $('name').textContent = name || 'No profile yet';
    var c = RF.profile.completeness(p);
    $('meter').style.width = c.percent + '%';
    $('meter-bar').setAttribute('aria-valuenow', String(c.percent));
    $('pct').textContent = c.percent + '%';
    $('complete').textContent = c.percent >= 100 ? 'Edit profile' : name ? 'Finish profile' : 'Set up profile';
    $('missing').textContent = !name ? 'Add your details once and every form gets them.' : c.missing.length ? 'Missing: ' + c.missing.slice(0, 2).join(', ') + (c.missing.length > 2 ? ' and ' + (c.missing.length - 2) + ' more' : '') : 'Profile complete';

    var cfg = RF.providers.resolve(data.settings.ai);
    var aiTxt;
    if (cfg.kind === 'none') aiTxt = 'Off';
    else if (!RF.providers.isReady(cfg)) aiTxt = cfg.short + ', not set up';
    else if (!data.settings.fill.useAI) aiTxt = 'Paused';
    else aiTxt = cfg.short;
    $('ai-status').textContent = aiTxt;
    $('ai-status').title = cfg.model || '';
    $('answers-count').textContent = data.answers.length ? data.answers.length + ' saved answer' + (data.answers.length > 1 ? 's' : '') : '';

    var got = await api.storage.local.get('applications');
    var apps = Array.isArray(got.applications) ? got.applications : [];
    var week = apps.filter(function (a) { return Date.now() - a.firstFilled < 7 * 864e5; }).length;
    $('apps').textContent = apps.length ? apps.length + ' tracked' + (week ? ', ' + week + ' this week' : '') : 'None yet';

    try {
      var cmds = await api.commands.getAll();
      var f = cmds.filter(function (x) { return x.name === 'fill-form'; })[0];
      $('shortcut').textContent = f && f.shortcut ? f.shortcut : '';
    } catch (e) { /* ignore */ }

    try { $('perm').hidden = await api.permissions.contains({ origins: ['<all_urls>'] }); } catch (e) { $('perm').hidden = true; }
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
      if (!res) throw new Error('The extension did not answer. Reload it from the extensions page.');
      if (res.error) throw new Error(res.error);
      if (res.busy) { showResult('Already filling this page. Check the panel on the page.'); return; }
      if (!res.fields) { showResult('No form fields on this page yet. Open the application form (you may need to press Apply on the site first).'); return; }
      var chips = node('div', 'chips');
      [['Filled', res.filled, 'leaf'], ['From saved answers', res.saved], ['By AI', res.ai], ['Need you', res.needs, 'marigold'], ['Replaced site values', res.replaced], ['Kept as they were', res.skippedExisting]]
        .filter(function (x) { return x[1] || x[0] === 'Filled'; })
        .forEach(function (x) { var c = node('span', 'chip' + (x[2] ? ' ' + x[2] : '')); c.appendChild(node('b', '', String(x[1]))); c.appendChild(document.createTextNode(' ' + x[0])); chips.appendChild(c); });
      var parts = [res.needs ? 'Answer the highlighted questions, then review and submit on the site.' : 'All detected fields are filled. Review the page, then submit on the site.'];
      if (res.aiError) parts.push(node('div', 'ai-err', 'AI: ' + res.aiError));
      parts.push(chips);
      showResult(parts);
      render();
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
    $('complete').addEventListener('click', function (e) { e.preventDefault(); openSettings('start'); });
    $('ai-change').addEventListener('click', function (e) { e.preventDefault(); openSettings('ai'); });
    $('apps-view').addEventListener('click', function (e) { e.preventDefault(); openSettings('applications'); });
    $('clear').addEventListener('click', async function (e) {
      e.preventDefault();
      var tab = await activeTab();
      if (tab) await api.runtime.sendMessage({ type: 'RF_CLEAR_TAB', tabId: tab.id });
      $('result').hidden = true;
    });
    $('panel').addEventListener('click', async function (e) {
      e.preventDefault();
      var tab = await activeTab();
      var res = tab && await api.runtime.sendMessage({ type: 'RF_PANEL_TAB', tabId: tab.id });
      if (res && res.items) window.close();
      else showResult('Nothing filled on this page yet. Press Autofill first.');
    });
    $('grant').addEventListener('click', function () {
      api.permissions.request({ origins: ['<all_urls>'] }).then(function (ok) { if (ok) $('perm').hidden = true; });
    });
  });
})();
