(function () {
  'use strict';
  var RF = globalThis.RF, api = RF.api, P = RF.profile;
  var $ = function (id) { return document.getElementById(id); };
  var data = null; // { profile, settings, answers, resumeFile }
  var saveTimer = null;

  function h(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) n.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  // ---------- saving ----------
  function flashSaved(txt) {
    var s = $('saved');
    s.textContent = txt || 'Saved ✓';
    clearTimeout(flashSaved.t);
    flashSaved.t = setTimeout(function () { s.textContent = ''; }, 1600);
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    $('saved').textContent = 'Saving…';
    saveTimer = setTimeout(saveNow, 450);
  }
  async function saveNow() {
    clearTimeout(saveTimer);
    try {
      syncCurrentJob();
      await P.saveProfile(data.profile);
      flashSaved();
      updateMeters();
    } catch (e) {
      $('saved').textContent = 'Save failed: ' + e.message;
    }
  }
  async function saveSettings() {
    try { await P.saveSettings(data.settings); flashSaved(); } catch (e) { $('saved').textContent = 'Save failed: ' + e.message; }
  }
  window.addEventListener('beforeunload', function () { if (saveTimer) saveNow(); });

  // ---------- validation hints ----------
  function validate(path, v) {
    if (!P.isFilled(v)) return '';
    v = String(v).trim();
    if (/email$/.test(path) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'This does not look like an email address.';
    if (/(phone|altPhone)$/.test(path) && v.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').length !== 10) return 'Enter a 10-digit mobile number.';
    if (/\.pin$/.test(path) && !/^\d{6}$/.test(v)) return 'PIN codes have 6 digits.';
    if (/linkedin$/.test(path) && !/linkedin\.com\//i.test(v)) return 'Paste your full LinkedIn profile URL.';
    if (/(github|portfolio)$/.test(path) && !/^https?:\/\//i.test(v)) return 'Start the link with https://';
    if (/percentage$/.test(path) && (parseFloat(v) > 100 || parseFloat(v) < 0)) return 'Percentage should be between 0 and 100.';
    if (/cgpa$/.test(path) && (parseFloat(v) > 10 || parseFloat(v) < 0)) return 'CGPA should be on a 10-point scale.';
    if (/expMonths$/.test(path) && (parseFloat(v) > 11)) return 'Use 0–11 here; whole years go in the years field.';
    if (/Ctc$/.test(path) && parseFloat(v) > 500) return 'Enter CTC in lakhs per annum (e.g. 6.5), not rupees.';
    return '';
  }

  // ---------- profile sections ----------
  function renderField(f) {
    var id = 'f_' + f.path.replace(/\./g, '_');
    var val = P.getPath(data.profile, f.path);
    var wrap = h('div', { class: 'field' + (f.type === 'textarea' || f.type === 'tags' ? ' span-2' : ''), 'data-path': f.path });
    var lab = h('label', { for: id, text: f.label });
    if (f.important) lab.appendChild(h('span', { class: 'imp', text: '•', title: 'Asked by most companies' }));
    wrap.appendChild(lab);
    var input;
    var onChange = function (v) {
      P.setPath(data.profile, f.path, v);
      var w = validate(f.path, v);
      warn.textContent = w;
      wrap.classList.toggle('missing-imp', !!f.important && !P.isFilled(v));
      if (dependents[f.path]) updateVisibility();
      scheduleSave();
    };
    if (f.type === 'select') {
      input = h('select', { id: id });
      input.appendChild(h('option', { value: '', text: '—' }));
      f.options.forEach(function (o) {
        var ov = typeof o === 'string' ? o : o.value, ol = typeof o === 'string' ? o : o.label;
        input.appendChild(h('option', { value: ov, text: ol }));
      });
      input.value = val == null ? '' : String(val);
      input.addEventListener('change', function () { onChange(input.value); });
    } else if (f.type === 'textarea') {
      input = h('textarea', { id: id, placeholder: f.placeholder || '', rows: 4 });
      input.value = val || '';
      input.addEventListener('input', function () { onChange(input.value); });
    } else if (f.type === 'tags') {
      input = renderTags(id, f, Array.isArray(val) ? val : [], function (arr) { onChange(arr); });
    } else {
      input = h('input', { id: id, type: f.type || 'text', placeholder: f.placeholder || '', autocomplete: f.autocomplete || 'off', step: f.type === 'number' ? 'any' : null });
      input.value = val == null ? '' : String(val);
      input.addEventListener('input', function () { onChange(input.value); });
    }
    wrap.appendChild(input);
    if (f.help) wrap.appendChild(h('div', { class: 'help', text: f.help }));
    var warn = h('div', { class: 'warn-txt', text: validate(f.path, val) });
    wrap.appendChild(warn);
    if (f.important && !P.isFilled(val)) wrap.classList.add('missing-imp');
    return wrap;
  }

  function renderTags(id, f, arr, onChange) {
    var box = h('div', { class: 'tags' });
    var input = h('input', { id: id, placeholder: f.placeholder || 'Type and press Enter' });
    function draw() {
      Array.prototype.slice.call(box.querySelectorAll('.tag')).forEach(function (t) { t.remove(); });
      arr.forEach(function (t, i) {
        var tag = h('span', { class: 'tag' }, [t, h('button', { type: 'button', title: 'Remove', 'aria-label': 'Remove ' + t, text: '×', onclick: function () { arr.splice(i, 1); draw(); onChange(arr.slice()); } })]);
        box.insertBefore(tag, input);
      });
    }
    function add() {
      input.value.split(',').map(function (s) { return s.trim(); }).filter(Boolean).forEach(function (v) {
        if (!arr.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) arr.push(v);
      });
      input.value = '';
      draw(); onChange(arr.slice());
    }
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
      if (e.key === 'Backspace' && !input.value && arr.length) { arr.pop(); draw(); onChange(arr.slice()); }
    });
    input.addEventListener('blur', function () { if (input.value.trim()) add(); });
    box.appendChild(input);
    box.addEventListener('click', function () { input.focus(); });
    draw();
    return box;
  }

  var dependents = {};
  function updateVisibility() {
    document.querySelectorAll('[data-path]').forEach(function (w) {
      var f = P.allFields().filter(function (x) { return x.path === w.getAttribute('data-path'); })[0];
      if (f && f.showIf) w.hidden = !P.isVisibleField(data.profile, f);
    });
  }

  function renderProfile() {
    var host = $('profile-sections');
    host.textContent = '';
    var nav = $('nav-profile');
    nav.textContent = '';
    P.SECTIONS.forEach(function (s) {
      s.fields.forEach(function (f) { if (f.showIf) dependents[f.showIf[0]] = true; });
      var grid = h('div', { class: 'grid' }, s.fields.map(renderField));
      host.appendChild(h('section', { class: 'card', id: 'sec-' + s.id }, [h('h2', { text: s.icon + ' ' + s.title }), grid]));
      nav.appendChild(h('a', { href: '#sec-' + s.id, 'data-nav': 'sec-' + s.id }, [h('span', { text: s.icon + ' ' + s.title }), h('span', { class: 'pct', 'data-pct': s.id })]));
    });
    updateVisibility();
  }

  function updateMeters() {
    var c = P.completeness(data.profile);
    $('meter').style.width = c.percent + '%';
    $('meter-txt').textContent = c.percent + '% complete';
    $('missing').textContent = c.missing.length ? 'Still missing (asked by most companies): ' + c.missing.join(', ') : '';
    P.SECTIONS.forEach(function (s) {
      var imp = s.fields.filter(function (f) { return f.important && P.isVisibleField(data.profile, f); });
      var el = document.querySelector('[data-pct="' + s.id + '"]');
      if (!el) return;
      if (!imp.length) { el.textContent = ''; return; }
      var done = imp.filter(function (f) { return P.isFilled(P.getPath(data.profile, f.path)); }).length;
      el.textContent = done === imp.length ? '✓' : done + '/' + imp.length;
    });
  }

  // ---------- experience ----------
  function syncCurrentJob() {
    var cur = (data.profile.experience || []).filter(function (e) { return e.current; })[0];
    if (!cur) return;
    var c = data.profile.career;
    if (!P.isFilled(c.currentCompany) && cur.company) c.currentCompany = cur.company;
    if (!P.isFilled(c.currentTitle) && cur.title) c.currentTitle = cur.title;
  }

  function renderExperience() {
    var list = $('exp-list');
    list.textContent = '';
    var exps = data.profile.experience = data.profile.experience || [];
    if (!exps.length) list.appendChild(h('div', { class: 'empty', text: 'No experience added. Freshers can skip this or add internships.' }));
    exps.forEach(function (e, i) {
      function fld(key, label, type, span) {
        var id = 'exp_' + i + '_' + key;
        var inp;
        if (type === 'textarea') { inp = h('textarea', { id: id, rows: 3 }); inp.value = e[key] || ''; }
        else { inp = h('input', { id: id, type: type || 'text' }); inp.value = e[key] || ''; }
        inp.addEventListener('input', function () { e[key] = inp.value; scheduleSave(); });
        return h('div', { class: 'field' + (span ? ' span-2' : '') }, [h('label', { for: id, text: label }), inp]);
      }
      var cur = h('input', { type: 'checkbox', id: 'exp_' + i + '_cur' });
      cur.checked = !!e.current;
      cur.addEventListener('change', function () {
        exps.forEach(function (x) { x.current = false; });
        e.current = cur.checked;
        renderExperience(); scheduleSave();
      });
      var box = h('div', { class: 'exp' }, [
        h('div', { class: 'exp-head' }, [h('span', { text: (e.title || 'Role') + (e.company ? ' — ' + e.company : '') }),
          h('button', { class: 'btn small danger', type: 'button', text: 'Remove', onclick: function () { exps.splice(i, 1); renderExperience(); scheduleSave(); } })]),
        h('div', { class: 'grid' }, [
          fld('company', 'Company'), fld('title', 'Designation / role'), fld('location', 'Location'),
          h('div', { class: 'field' }, [h('label', { class: 'check' }, [cur, ' I currently work here'])]),
          fld('start', 'Start (month)', 'month'), e.current ? null : fld('end', 'End (month)', 'month'),
          fld('description', 'What you did (2–4 lines)', 'textarea', true)
        ].filter(Boolean))
      ]);
      list.appendChild(box);
    });
  }

  // ---------- resume ----------
  function renderResume() {
    var box = $('resume-current');
    box.textContent = '';
    var f = data.resumeFile;
    if (!f) { box.appendChild(h('span', { class: 'muted', text: 'No resume uploaded yet.' })); return; }
    box.appendChild(h('span', { text: '📎 ' + f.name + ' · ' + Math.round(f.size / 1024) + ' KB' }));
    box.appendChild(h('button', { class: 'btn small danger', type: 'button', text: 'Remove', onclick: async function () {
      await api.storage.local.remove('resumeFile'); data.resumeFile = null; renderResume(); flashSaved('Removed');
    } }));
  }
  function setupResume() {
    $('resume-input').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      if (file.size > 5 * 1024 * 1024) { alert('That file is larger than 5 MB. Please upload a smaller PDF.'); return; }
      var reader = new FileReader();
      reader.onload = async function () {
        data.resumeFile = { name: file.name, type: file.type || 'application/pdf', size: file.size, dataUrl: reader.result, t: Date.now() };
        await api.storage.local.set({ resumeFile: data.resumeFile });
        renderResume(); flashSaved('Resume saved ✓');
      };
      reader.readAsDataURL(file);
      e.target.value = '';
    });
  }

  // ---------- saved answers ----------
  function renderAnswers() {
    var list = $('ans-list');
    list.textContent = '';
    var q = $('ans-search').value.trim().toLowerCase();
    var items = data.answers.filter(function (a) { return !q || (a.q + ' ' + a.a).toLowerCase().indexOf(q) !== -1; });
    if (!items.length) { list.appendChild(h('div', { class: 'empty', text: data.answers.length ? 'No answers match your search.' : 'No saved answers yet.' })); return; }
    items.forEach(function (a) {
      var qi = h('input', { type: 'text', 'aria-label': 'Question' }); qi.value = a.q;
      var ai = h('textarea', { rows: 3, 'aria-label': 'Answer' }); ai.value = a.a;
      var persist = debounce(function () { a.q = qi.value; a.a = ai.value; a.t = Date.now(); P.saveAnswers(data.answers).then(function () { flashSaved(); }); }, 450);
      qi.addEventListener('input', persist); ai.addEventListener('input', persist);
      list.appendChild(h('div', { class: 'ans' }, [qi, ai, h('div', { class: 'ans-meta' }, [
        h('span', { text: a.host ? 'Saved from ' + a.host : '' }),
        h('button', { class: 'btn small danger', type: 'button', text: 'Delete', onclick: function () {
          data.answers.splice(data.answers.indexOf(a), 1); P.saveAnswers(data.answers).then(function () { renderAnswers(); flashSaved('Deleted'); });
        } })
      ])]));
    });
  }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }

  // ---------- AI provider ----------
  function renderAI() {
    var sel = $('ai-provider');
    sel.textContent = '';
    RF.providers.PROVIDERS.forEach(function (p) { sel.appendChild(h('option', { value: p.id, text: p.name })); });
    sel.value = data.settings.ai.provider || 'none';
    refreshAIFields();
  }
  function refreshAIFields() {
    var ai = data.settings.ai, id = ai.provider || 'none', p = RF.providers.getProvider(id);
    var none = p.kind === 'none';
    ['ai-key-wrap', 'ai-base-wrap'].forEach(function (x) { $(x).hidden = none; });
    $('ai-model').closest('.field').hidden = none;
    $('ai-test').hidden = none; $('ai-test-out').textContent = '';
    if (none) return;
    $('ai-key-wrap').hidden = !p.needsKey && !p.local;
    $('ai-key').value = (ai.keys && ai.keys[id]) || '';
    $('ai-key').placeholder = p.needsKey ? 'Paste your API key' : 'Optional — only if your server needs one';
    var help = $('ai-key-help'); help.textContent = '';
    if (p.keyUrl) { help.appendChild(document.createTextNode('Get a key: ')); help.appendChild(h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener', text: p.keyUrl.replace(/^https:\/\//, '') })); help.appendChild(document.createTextNode(' — stored only in this browser.')); }
    $('ai-base-wrap').hidden = !p.local;
    $('ai-base').value = (ai.baseUrls && ai.baseUrls[id]) || p.baseUrl || '';
    $('ai-base').placeholder = p.baseUrl || 'http://localhost:8080/v1';
    $('ai-base-help').textContent = p.id === 'ollama' ? 'Default Ollama address. Remember the OLLAMA_ORIGINS step in the laptop guide below.' : p.id === 'lmstudio' ? 'Default LM Studio server address.' : 'Base URL of an OpenAI-compatible server, ending in /v1.';
    $('ai-model').value = (ai.models && ai.models[id]) || p.defaultModel || '';
    $('ai-model-help').textContent = p.hint || (p.local ? 'Click "Load models" to list the models installed on your machine.' : 'Default works; "Load models" lists everything your key can use.');
    $('ai-models').textContent = '';
    refreshConsent();
  }
  async function refreshConsent() {
    var cfg = RF.providers.resolve(data.settings.ai);
    var need = RF.providers.sendsOffDevice(cfg) && (await RF.providers.hasConsent()) === false;
    $('ai-consent').hidden = !need;
  }
  function setupAI() {
    $('ai-provider').addEventListener('change', function () { data.settings.ai.provider = this.value; refreshAIFields(); saveSettings(); });
    $('ai-key').addEventListener('input', debounce(function () { data.settings.ai.keys[data.settings.ai.provider] = $('ai-key').value.trim(); saveSettings(); }, 400));
    $('ai-base').addEventListener('input', debounce(function () { data.settings.ai.baseUrls[data.settings.ai.provider] = $('ai-base').value.trim(); saveSettings(); refreshConsent(); }, 400));
    $('ai-model').addEventListener('input', debounce(function () { data.settings.ai.models[data.settings.ai.provider] = $('ai-model').value.trim(); saveSettings(); }, 400));
    $('ai-consent-btn').addEventListener('click', function () {
      RF.providers.requestConsent().then(refreshConsent); // called directly from the click: Firefox requires a user action
    });
    $('ai-key-show').addEventListener('click', function () { var k = $('ai-key'); k.type = k.type === 'password' ? 'text' : 'password'; this.textContent = k.type === 'password' ? 'Show' : 'Hide'; });
    $('ai-load').addEventListener('click', async function () {
      var b = this; b.disabled = true; b.textContent = 'Loading…';
      try {
        var res = await send({ type: 'RF_LIST_MODELS', ai: currentAI(), providerId: data.settings.ai.provider });
        var dl = $('ai-models'); dl.textContent = '';
        res.models.forEach(function (m) { dl.appendChild(h('option', { value: m })); });
        setTestOut(res.models.length ? res.models.length + ' models found — click the Model box to pick one.' : 'No models found. For Ollama run "ollama pull llama3.1:8b" first.', !!res.models.length);
        if (res.models.length && !$('ai-model').value) { $('ai-model').value = res.models[0]; data.settings.ai.models[data.settings.ai.provider] = res.models[0]; saveSettings(); }
      } catch (e) { setTestOut(e.message, false); }
      b.disabled = false; b.textContent = 'Load models';
    });
    $('ai-test').addEventListener('click', async function () {
      var b = this; b.disabled = true; b.textContent = 'Testing…';
      setTestOut('', true);
      try {
        await saveSettings();
        var r = await send({ type: 'RF_TEST_PROVIDER', ai: currentAI(), providerId: data.settings.ai.provider });
        setTestOut(r.ok ? '✓ Working — ' + r.model + ' answered in ' + (r.ms / 1000).toFixed(1) + 's' : 'Connected, but the model did not follow the JSON format. Try a larger model. Reply: ' + r.sample, r.ok);
      } catch (e) { setTestOut('✗ ' + e.message, false); }
      b.disabled = false; b.textContent = 'Test connection';
    });
  }
  function currentAI() {
    var ai = JSON.parse(JSON.stringify(data.settings.ai));
    var id = ai.provider;
    ai.keys[id] = $('ai-key').value.trim(); ai.baseUrls[id] = $('ai-base').value.trim(); ai.models[id] = $('ai-model').value.trim();
    data.settings.ai = ai;
    return ai;
  }
  function setTestOut(t, ok) { var o = $('ai-test-out'); o.textContent = t; o.className = 'test-out ' + (t ? (ok ? 'ok' : 'err') : ''); }
  async function send(msg) {
    var res = await api.runtime.sendMessage(msg);
    if (!res) throw new Error('No response from the extension background. Reload the extension.');
    if (res.error) throw new Error(res.error);
    return res;
  }

  // ---------- behaviour ----------
  function setupBehaviour() {
    ['useAI', 'attachResume', 'overwrite', 'showPanel'].forEach(function (k) {
      var el = $('set-' + k);
      el.checked = data.settings.fill[k] !== false && !!(data.settings.fill[k] || k !== 'overwrite');
      if (k === 'overwrite') el.checked = !!data.settings.fill.overwrite;
      el.addEventListener('change', function () { data.settings.fill[k] = el.checked; saveSettings(); });
    });
    var isFirefox = typeof globalThis.browser !== 'undefined' && /firefox/i.test(navigator.userAgent);
    $('shortcut-where').textContent = isFirefox ? 'about:addons → ⚙ → Manage Extension Shortcuts' : 'chrome://extensions/shortcuts';
    api.commands.getAll().then(function (c) { var f = c.filter(function (x) { return x.name === 'fill-form'; })[0]; if (f && f.shortcut) $('shortcut-txt').textContent = f.shortcut; }).catch(function () {});
  }

  // ---------- backup ----------
  function setupBackup() {
    $('export').addEventListener('click', function () {
      var settings = JSON.parse(JSON.stringify(data.settings));
      if (!$('export-keys').checked) settings.ai.keys = {};
      var blob = new Blob([JSON.stringify({ app: 'ResumeFlow', version: 3, exportedAt: new Date().toISOString(), profile: data.profile, answers: data.answers, settings: settings }, null, 2)], { type: 'application/json' });
      var a = h('a', { href: URL.createObjectURL(blob), download: 'resumeflow-backup.json' });
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('import').addEventListener('change', function (e) {
      var file = e.target.files[0]; if (!file) return;
      var r = new FileReader();
      r.onload = async function () {
        try {
          var j = JSON.parse(r.result);
          var profile, answers = [], settings = null;
          if (j.app === 'ResumeFlow' && j.profile) { profile = j.profile; answers = j.answers || []; settings = j.settings || null; }
          else if (j.personal && (j.education || j.experience)) { var m = P.migrateV2(j, null); profile = m.profile; }
          else throw new Error('Not a ResumeFlow backup file.');
          if (!confirm('Replace your current profile with the one in "' + file.name + '"?')) return;
          data.profile = P.merge(P.defaults(), profile);
          await P.saveProfile(data.profile);
          if (answers.length) { data.answers = answers; await P.saveAnswers(answers); }
          if (settings) {
            var keep = data.settings.ai.keys;
            data.settings = P.merge(P.defaultSettings(), settings);
            if (!Object.keys(data.settings.ai.keys || {}).length) data.settings.ai.keys = keep;
            await P.saveSettings(data.settings);
          }
          renderAll(); flashSaved('Imported ✓');
        } catch (err) { alert('Import failed: ' + err.message); }
      };
      r.readAsText(file);
      e.target.value = '';
    });
    $('reset').addEventListener('click', async function () {
      if (!confirm('Delete your profile, saved answers, resume file and AI keys from this browser? This cannot be undone.')) return;
      await api.storage.local.clear();
      data = await P.loadAll();
      renderAll(); flashSaved('Reset');
    });
  }

  // ---------- nav ----------
  function setupNav() {
    var links = function () { return Array.prototype.slice.call(document.querySelectorAll('[data-nav]')); };
    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links().forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === en.target.id); });
      });
    }, { rootMargin: '-80px 0px -70% 0px' });
    document.querySelectorAll('main > section, #profile-sections > section').forEach(function (s) { obs.observe(s); });
    document.addEventListener('click', function (e) {
      var b = e.target.closest('.copy');
      if (!b) return;
      var code = b.parentElement.querySelector('code').textContent.replace(/\s+#.*$/, '');
      navigator.clipboard.writeText(code).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1200); });
    });
    if (location.hash) {
      var target = location.hash === '#profile' ? $('profile') : document.querySelector(location.hash);
      if (target) setTimeout(function () { target.scrollIntoView(); }, 50);
    }
  }

  function renderAll() {
    renderProfile(); renderExperience(); renderResume(); renderAnswers(); renderAI(); updateMeters();
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      $('ver').textContent = 'v' + api.runtime.getManifest().version;
      data = await P.loadAll();
      renderAll();
      setupResume(); setupAI(); setupBehaviour(); setupBackup(); setupNav();
      $('exp-add').addEventListener('click', function () {
        data.profile.experience.push({ company: '', title: '', location: '', start: '', end: '', current: !data.profile.experience.some(function (x) { return x.current; }), description: '' });
        renderExperience(); scheduleSave();
      });
      $('ans-search').addEventListener('input', renderAnswers);
      $('ans-add').addEventListener('click', function () {
        data.answers.unshift({ q: 'New question', a: '', t: Date.now() });
        $('ans-search').value = '';
        renderAnswers();
        var first = document.querySelector('#ans-list .ans input');
        if (first) { first.focus(); first.select(); }
      });
    } catch (e) {
      document.body.prepend(h('div', { class: 'notice error', text: 'Could not load ResumeFlow data: ' + e.message }));
    }
  });
})();
