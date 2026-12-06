(function () {
  'use strict';
  var RF = globalThis.RF, api = RF.api, P = RF.profile;
  var $ = function (id) { return document.getElementById(id); };
  var data = null;   // { profile, settings, answers, resumeFile }
  var apps = [];     // tracked applications
  var reports = [];  // form reports
  var saveTimer = null;
  var STATUSES = ['Filled', 'Applied', 'Interview', 'Offer', 'Rejected', 'Withdrawn'];

  function h(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function debounce(fn, ms) { var t; return function () { var a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); }; }
  function toast(msg, isError) {
    var t = $('toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { t.className = 'toast'; }, isError ? 6000 : 2600);
  }
  async function send(msg) {
    var res = await api.runtime.sendMessage(msg);
    if (!res) throw new Error('The extension did not answer. Reload it from the extensions page.');
    if (res.error) throw new Error(res.error);
    return res;
  }

  // ---------- saving ----------
  function flashSaved(txt) {
    var s = $('saved');
    s.textContent = txt || 'Saved';
    clearTimeout(flashSaved.t);
    flashSaved.t = setTimeout(function () { s.textContent = ''; }, 1600);
  }
  function scheduleSave() {
    clearTimeout(saveTimer);
    $('saved').textContent = 'Saving…';
    saveTimer = setTimeout(saveNow, 450);
  }
  async function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    try {
      syncCurrentJob();
      await P.saveProfile(data.profile);
      flashSaved();
      updateStatus();
    } catch (e) { $('saved').textContent = 'Not saved: ' + e.message; }
  }
  async function saveSettings() {
    try { await P.saveSettings(data.settings); flashSaved(); updateStatus(); } catch (e) { $('saved').textContent = 'Not saved: ' + e.message; }
  }
  window.addEventListener('beforeunload', function () { if (saveTimer) saveNow(); });

  // ---------- validation ----------
  function validate(path, v) {
    if (!P.isFilled(v)) return '';
    v = String(v).trim();
    if (/email$/.test(path) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return 'This doesn\'t look like an email address.';
    if (/(phone|altPhone)$/.test(path) && v.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '').length !== 10) return 'Enter a 10-digit mobile number.';
    if (/\.pin$/.test(path) && !/^\d{6}$/.test(v)) return 'PIN codes have 6 digits.';
    if (/linkedin$/.test(path) && !/linkedin\.com\//i.test(v)) return 'Paste your full LinkedIn profile link.';
    if (/(github|portfolio)$/.test(path) && !/^https?:\/\//i.test(v)) return 'Start the link with https://';
    if (/percentage$/.test(path) && (parseFloat(v) > 100 || parseFloat(v) < 0)) return 'Use a number from 0 to 100.';
    if (/cgpa$/.test(path) && (parseFloat(v) > 10 || parseFloat(v) < 0)) return 'CGPA is on a 10-point scale.';
    if (/expMonths$/.test(path) && parseFloat(v) > 11) return 'Use 0 to 11 here; whole years go in the years field.';
    if (/Ctc$/.test(path) && parseFloat(v) > 500) return 'Enter lakhs per annum, for example 6.5, not rupees.';
    return '';
  }

  // ---------- profile ----------
  var dependents = {};
  function renderField(f) {
    var id = 'f_' + f.path.replace(/\./g, '_');
    var val = P.getPath(data.profile, f.path);
    var wrap = h('div', { class: 'field' + (f.type === 'textarea' || f.type === 'tags' ? ' span-2' : ''), 'data-path': f.path });
    var lab = h('label', { for: id }, [f.label]);
    if (f.important) lab.appendChild(h('span', { class: 'key', text: 'asked often' }));
    wrap.appendChild(lab);
    var warn = h('div', { class: 'warn-txt', text: validate(f.path, val) });
    var onChange = function (v) {
      P.setPath(data.profile, f.path, v);
      warn.textContent = validate(f.path, v);
      wrap.classList.toggle('missing', !!f.important && !P.isFilled(v));
      if (dependents[f.path]) updateVisibility();
      scheduleSave();
    };
    var input;
    if (f.type === 'select') {
      input = h('select', { id: id }, [h('option', { value: '', text: 'Choose…' })]);
      f.options.forEach(function (o) {
        input.appendChild(h('option', { value: typeof o === 'string' ? o : o.value, text: typeof o === 'string' ? o : o.label }));
      });
      input.value = val == null ? '' : String(val);
      input.addEventListener('change', function () { onChange(input.value); });
    } else if (f.type === 'textarea') {
      input = h('textarea', { id: id, placeholder: f.placeholder || '', rows: 4 });
      input.value = val || '';
      input.addEventListener('input', function () { onChange(input.value); });
    } else if (f.type === 'tags') {
      input = renderTags(id, f, Array.isArray(val) ? val.slice() : [], onChange);
    } else {
      input = h('input', { id: id, type: f.type || 'text', placeholder: f.placeholder || '', autocomplete: f.autocomplete || 'off', step: f.type === 'number' ? 'any' : null, inputmode: f.type === 'tel' ? 'numeric' : null });
      input.value = val == null ? '' : String(val);
      input.addEventListener('input', function () { onChange(input.value); });
    }
    wrap.appendChild(input);
    if (f.help) wrap.appendChild(h('div', { class: 'help', text: f.help }));
    wrap.appendChild(warn);
    if (f.important && !P.isFilled(val)) wrap.classList.add('missing');
    return wrap;
  }

  function renderTags(id, f, arr, onChange) {
    var box = h('div', { class: 'tags' });
    var input = h('input', { id: id, placeholder: f.placeholder || 'Type and press Enter' });
    function draw() {
      Array.prototype.slice.call(box.querySelectorAll('.tag')).forEach(function (t) { t.remove(); });
      arr.forEach(function (t, i) {
        box.insertBefore(h('span', { class: 'tag' }, [t, h('button', { type: 'button', 'aria-label': 'Remove ' + t, text: '×', onclick: function () { arr.splice(i, 1); draw(); onChange(arr.slice()); } })]), input);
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
    box.addEventListener('click', function (e) { if (e.target === box) input.focus(); });
    draw();
    return box;
  }

  function updateVisibility() {
    var byPath = {};
    P.allFields().forEach(function (f) { byPath[f.path] = f; });
    document.querySelectorAll('[data-path]').forEach(function (w) {
      var f = byPath[w.getAttribute('data-path')];
      if (f && f.showIf) w.hidden = !P.isVisibleField(data.profile, f);
    });
  }

  function renderProfile() {
    var host = $('profile-sections'), nav = $('nav-profile');
    host.textContent = ''; nav.textContent = '';
    P.SECTIONS.forEach(function (s) {
      s.fields.forEach(function (f) { if (f.showIf) dependents[f.showIf[0]] = true; });
      host.appendChild(h('section', { class: 'block', id: 'sec-' + s.id }, [h('h2', { text: s.title }), h('div', { class: 'grid' }, s.fields.map(renderField))]));
      nav.appendChild(h('a', { href: '#sec-' + s.id, 'data-nav': 'sec-' + s.id }, [h('span', { text: s.title }), h('span', { class: 'st', 'data-pct': s.id })]));
    });
    updateVisibility();
  }

  // ---------- status: meter, rail, steps ----------
  function updateStatus() {
    var c = P.completeness(data.profile);
    $('meter').style.width = c.percent + '%';
    $('meter-bar').setAttribute('aria-valuenow', String(c.percent));
    $('meter-txt').textContent = 'Profile ' + c.percent + '% complete';
    P.SECTIONS.forEach(function (s) {
      var el = document.querySelector('[data-pct="' + s.id + '"]');
      if (!el) return;
      var imp = s.fields.filter(function (f) { return f.important && P.isVisibleField(data.profile, f); });
      var done = imp.filter(function (f) { return P.isFilled(P.getPath(data.profile, f.path)); }).length;
      el.textContent = !imp.length ? '' : done === imp.length ? '✓' : done + '/' + imp.length;
      el.classList.toggle('done', imp.length > 0 && done === imp.length);
    });
    setSt('st-resume', data.resumeFile ? '✓' : '', !!data.resumeFile);
    setSt('st-exp', data.profile.experience.length ? String(data.profile.experience.length) : '');
    setSt('st-apps', apps.length ? String(apps.length) : '');
    setSt('st-ans', data.answers.length ? String(data.answers.length) : '');
    setSt('st-rep', reports.length ? String(reports.length) : '');
    var cfg = RF.providers.resolve(data.settings.ai);
    setSt('st-ai', cfg.kind === 'none' ? 'off' : RF.providers.isReady(cfg) ? 'on' : 'setup', RF.providers.isReady(cfg));
    renderSteps(c);
  }
  function setSt(id, txt, done) { var e = $(id); if (!e) return; e.textContent = txt; e.classList.toggle('done', !!done); }

  function renderSteps(c) {
    var cfg = RF.providers.resolve(data.settings.ai);
    var steps = [
      { done: !!data.resumeFile, title: 'Add your resume', text: 'It is attached to upload fields and can fill this profile for you.', go: 'resume', cta: data.resumeFile ? 'Replace resume' : 'Add resume' },
      { done: c.percent >= 90, title: 'Check your profile', text: c.percent >= 90 ? 'Looks complete. Keep it up to date as things change.' : c.missing.length + ' details companies usually ask for are missing.', go: firstMissingSection(), cta: 'Fill in missing details' },
      { done: RF.providers.isReady(cfg), optional: true, title: 'Choose an AI helper', text: 'For open questions like "Why do you want to join us?". Free options available.', go: 'ai', cta: 'Set up AI' },
      { done: apps.length > 0, title: 'Fill your first form', text: 'Open a job application and press the ResumeFlow button or Alt+Shift+F.', go: 'behaviour', cta: 'See options' }
    ];
    var ol = $('steps');
    ol.textContent = '';
    steps.forEach(function (s) {
      var title = h('b', {}, [s.title]);
      if (s.optional) title.appendChild(h('span', { class: 'opt', text: 'optional' }));
      ol.appendChild(h('li', { class: s.done ? 'done' : '' }, [title, h('span', { text: s.text }),
        h('button', { class: 'btn small' + (s.done ? ' quiet' : ''), type: 'button', text: s.cta, onclick: function () { goTo(s.go); } })]));
    });
  }
  function firstMissingSection() {
    for (var i = 0; i < P.SECTIONS.length; i++) {
      var s = P.SECTIONS[i];
      if (s.fields.some(function (f) { return f.important && P.isVisibleField(data.profile, f) && !P.isFilled(P.getPath(data.profile, f.path)); })) return 'sec-' + s.id;
    }
    return 'sec-personal';
  }
  function goTo(id) {
    var el = $(id);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    var first = el.querySelector('.field.missing input, .field.missing select, .field.missing textarea, input, select, textarea, button');
    if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 450);
  }

  // ---------- resume file + import ----------
  function renderResume() {
    var f = data.resumeFile;
    $('drop').classList.toggle('has-file', !!f);
    $('drop-title').textContent = f ? f.name : 'Drop your resume here or choose a file';
    $('drop-sub').textContent = f ? Math.max(1, Math.round(f.size / 1024)) + ' KB. Drop another file to replace it.' : 'PDF works best. Word files are attached but can\'t be read. Up to 5 MB.';
    $('resume-actions').hidden = !f;
    var isPdf = f && /pdf/i.test(f.type + f.name);
    var cfg = RF.providers.resolve(data.settings.ai);
    var ready = RF.providers.isReady(cfg);
    $('import-ai').disabled = !isPdf || !ready;
    $('import-quick').disabled = !isPdf;
    $('import-hint').textContent = !f ? '' : !isPdf ? 'Only PDFs can be read. Save your resume as PDF to fill the profile from it.'
      : ready ? 'AI reading sends your resume text to ' + cfg.short + (cfg.local ? ' on this computer.' : '. Quick import stays on this computer but finds less.')
      : 'Quick import reads your PDF on this computer. Set up an AI helper for a more complete import.';
  }

  function storeResume(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('That file is over 5 MB. Please use a smaller PDF.', true); return; }
    var reader = new FileReader();
    reader.onload = async function () {
      data.resumeFile = { name: file.name, type: file.type || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream'), size: file.size, dataUrl: reader.result, t: Date.now() };
      await api.storage.local.set({ resumeFile: data.resumeFile });
      renderResume(); updateStatus(); toast('Resume saved');
    };
    reader.readAsDataURL(file);
  }

  function setupResume() {
    var drop = $('drop');
    $('resume-input').addEventListener('change', function (e) { storeResume(e.target.files[0]); e.target.value = ''; });
    ['dragenter', 'dragover'].forEach(function (t) { drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (t) { drop.addEventListener(t, function () { drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { e.preventDefault(); storeResume(e.dataTransfer.files[0]); });
    $('resume-remove').addEventListener('click', async function () {
      await api.storage.local.remove('resumeFile'); data.resumeFile = null; renderResume(); updateStatus(); toast('Resume removed');
    });
    $('import-quick').addEventListener('click', function () { runImport(false, this); });
    $('import-ai').addEventListener('click', function () { runImport(true, this); });
  }

  async function pdfText(dataUrl) {
    var pdfjs = await import('../vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = api.runtime.getURL('vendor/pdf.worker.min.mjs');
    var bin = atob(String(dataUrl).split(',')[1]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false }).promise;
    var out = [];
    for (var p = 1; p <= Math.min(doc.numPages, 6); p++) {
      var page = await doc.getPage(p);
      var tc = await page.getTextContent();
      var line = '', lastY = null;
      tc.items.forEach(function (it) {
        var y = it.transform ? Math.round(it.transform[5]) : lastY;
        if (lastY !== null && Math.abs(y - lastY) > 2 && line.trim()) { out.push(line); line = ''; }
        line += (line && !/\s$/.test(line) && it.str && !/^\s/.test(it.str) ? ' ' : '') + it.str;
        if (it.hasEOL) { out.push(line); line = ''; }
        lastY = y;
      });
      if (line.trim()) out.push(line);
    }
    return out.join('\n');
  }

  async function runImport(useAI, btn) {
    var label = btn.textContent;
    btn.disabled = true; btn.textContent = useAI ? 'Reading with AI…' : 'Reading…';
    try {
      var text = await pdfText(data.resumeFile.dataUrl);
      if (text.replace(/\s/g, '').length < 80) throw new Error('This PDF has no readable text (it may be a scanned image). Fill the profile by hand.');
      var parsed, src;
      if (useAI) {
        var res = await send({ type: 'RF_PARSE_RESUME', text: text });
        parsed = res.profile; src = 'Read by ' + res.provider + '.';
      } else {
        parsed = RF.resumeParse.parse(text); src = 'Read on this computer, without AI.';
      }
      showImport(parsed, src + ' Tick what you want to add. Fields you already filled are unticked.');
    } catch (e) {
      toast(e.message || String(e), true);
    } finally {
      btn.textContent = label; renderResume();
    }
  }

  // Turn parsed resume data into reviewable rows that match the profile schema.
  function importRows(parsed) {
    var rows = [], fields = {};
    P.allFields().forEach(function (f) { fields[f.path] = f; });
    function norm(f, v) {
      if (v === null || v === undefined) return '';
      if (f.type === 'tags') return Array.isArray(v) ? v.map(String).filter(Boolean) : String(v).split(/\s*,\s*/).filter(Boolean);
      v = String(v).trim();
      if (!v) return '';
      if (/phone$|altPhone$/.test(f.path)) v = v.replace(/\D/g, '').slice(-10);
      if (/\.dob$/.test(f.path)) { var m = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(v); if (m) v = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return ''; }
      if (f.type === 'select') {
        var opts = f.options.map(function (o) { return typeof o === 'string' ? o : o.value; });
        var hit = opts.filter(function (o) { return o.toLowerCase() === v.toLowerCase(); })[0];
        return hit || '';
      }
      if (f.type === 'number') { var n = parseFloat(v.replace(/[^0-9.]/g, '')); return isNaN(n) ? '' : String(n); }
      return v;
    }
    (function walk(obj, prefix) {
      Object.keys(obj || {}).forEach(function (k) {
        var path = prefix ? prefix + '.' + k : k;
        var v = obj[k];
        if (path === 'experience') return;
        if (fields[path]) {
          var nv = norm(fields[path], v);
          if (!P.isFilled(nv)) return;
          var cur = P.getPath(data.profile, path);
          if (fields[path].type === 'tags') {
            var have = (cur || []).map(function (x) { return String(x).toLowerCase(); });
            var add = nv.filter(function (x) { return have.indexOf(x.toLowerCase()) === -1; });
            if (add.length) rows.push({ path: path, label: fields[path].label, value: (cur || []).concat(add), show: '+ ' + add.join(', '), was: '', checked: true });
          } else if (String(cur || '') !== String(nv)) {
            rows.push({ path: path, label: fields[path].label, value: nv, show: nv, was: P.isFilled(cur) ? String(cur) : '', checked: !P.isFilled(cur) });
          }
        } else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, path);
      });
    })(parsed, '');
    var exp = Array.isArray(parsed.experience) ? parsed.experience.filter(function (e) { return e && (e.company || e.title); }) : [];
    // same job if same company and same start month, or titles share a word
    var isKnown = function (e) {
      return data.profile.experience.some(function (k) {
        if (String(k.company || '').toLowerCase().trim() !== String(e.company || '').toLowerCase().trim()) return false;
        if (k.start && e.start && String(e.start).slice(0, 7) === k.start) return true;
        var a = String(k.title || '').toLowerCase().split(/\W+/), b = String(e.title || '').toLowerCase().split(/\W+/);
        return a.some(function (w) { return w.length > 2 && b.indexOf(w) !== -1; });
      });
    };
    var newExp = exp.filter(function (e) { return !isKnown(e); }).map(function (e) {
      return { company: String(e.company || ''), title: String(e.title || ''), location: String(e.location || ''), start: /^\d{4}-\d{2}/.test(e.start || '') ? e.start.slice(0, 7) : '', end: /^\d{4}-\d{2}/.test(e.end || '') ? e.end.slice(0, 7) : '', current: !!e.current, description: String(e.description || '').slice(0, 1500) };
    });
    if (newExp.length) rows.push({ path: 'experience', label: 'Work history', value: newExp, show: newExp.map(function (e) { return e.title + (e.company ? ' at ' + e.company : ''); }).join('; '), was: '', checked: true });
    return rows;
  }

  function showImport(parsed, srcText) {
    var rows = importRows(parsed);
    if (!rows.length) { toast('Nothing new found in your resume. Your profile already has these details.'); return; }
    var list = $('import-list');
    list.textContent = '';
    $('import-src').textContent = srcText;
    rows.forEach(function (r, i) {
      var cb = h('input', { type: 'checkbox', 'data-i': String(i) });
      cb.checked = r.checked;
      var v = h('span', { class: 'v' }, [r.show]);
      if (r.was) v.appendChild(h('span', { class: 'was', text: r.was }));
      list.appendChild(h('label', { class: 'imp' }, [cb, h('span', { class: 'k', text: r.label }), v]));
    });
    var all = $('import-all');
    all.checked = rows.every(function (r) { return r.checked; });
    all.onchange = function () { list.querySelectorAll('input').forEach(function (c) { c.checked = all.checked; }); };
    var dlg = $('import-dialog');
    dlg.onclose = async function () {
      if (dlg.returnValue !== 'apply') return;
      var n = 0;
      list.querySelectorAll('input:checked').forEach(function (c) {
        var r = rows[+c.getAttribute('data-i')];
        if (r.path === 'experience') { data.profile.experience = data.profile.experience.concat(r.value); }
        else P.setPath(data.profile, r.path, r.value);
        n++;
      });
      if (!n) return;
      await saveNow();
      renderProfile(); renderExperience(); updateStatus();
      toast('Added ' + n + ' detail' + (n > 1 ? 's' : '') + ' to your profile. Check the highlighted sections.');
    };
    dlg.showModal();
  }

  // ---------- work history ----------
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
    if (!exps.length) list.appendChild(h('div', { class: 'empty', text: 'No jobs yet. Freshers can add internships here, or skip this.' }));
    exps.forEach(function (e, i) {
      function fld(key, label, type, span) {
        var id = 'exp_' + i + '_' + key;
        var inp = type === 'textarea' ? h('textarea', { id: id, rows: 3 }) : h('input', { id: id, type: type || 'text' });
        inp.value = e[key] || '';
        inp.addEventListener('input', function () { e[key] = inp.value; if (key === 'title' || key === 'company') head.textContent = title(); scheduleSave(); });
        return h('div', { class: 'field' + (span ? ' span-2' : '') }, [h('label', { for: id, text: label }), inp]);
      }
      function title() { return (e.title || 'New job') + (e.company ? ' at ' + e.company : ''); }
      var head = h('b', { text: title() });
      var cur = h('input', { type: 'checkbox' });
      cur.checked = !!e.current;
      cur.addEventListener('change', function () {
        exps.forEach(function (x) { x.current = false; });
        e.current = cur.checked;
        renderExperience(); scheduleSave();
      });
      list.appendChild(h('div', { class: 'exp' }, [
        h('div', { class: 'exp-head' }, [head, h('button', { class: 'btn small quiet danger', type: 'button', text: 'Remove', onclick: function () { exps.splice(i, 1); renderExperience(); scheduleSave(); } })]),
        h('div', { class: 'grid' }, [
          fld('title', 'Designation'), fld('company', 'Company'), fld('location', 'Location'),
          h('div', { class: 'field' }, [h('label', { class: 'check' }, [cur, 'I work here now'])]),
          fld('start', 'Started', 'month'), e.current ? null : fld('end', 'Left', 'month'),
          fld('description', 'What you did (2 to 4 lines)', 'textarea', true)
        ].filter(Boolean))
      ]));
    });
  }

  // ---------- applications ----------
  var appFilter = 'All';
  function renderApps() {
    var f = $('apps-filters'); f.textContent = '';
    var counts = { All: apps.length };
    apps.forEach(function (a) { counts[a.status] = (counts[a.status] || 0) + 1; });
    ['All'].concat(STATUSES).forEach(function (s) {
      if (s !== 'All' && !counts[s]) return;
      f.appendChild(h('button', { type: 'button', 'aria-pressed': String(appFilter === s), text: s + ' ' + (counts[s] || 0), onclick: function () { appFilter = s; renderApps(); } }));
    });
    var list = $('apps-list'); list.textContent = '';
    var shown = apps.filter(function (a) { return appFilter === 'All' || a.status === appFilter; });
    if (!apps.length) { list.appendChild(h('div', { class: 'empty', text: 'No applications yet. They appear here after you fill your first form.' })); f.textContent = ''; return; }
    var persist = debounce(function () { api.storage.local.set({ applications: apps }).then(function () { flashSaved(); }); }, 400);
    var rows = shown.map(function (a) {
      var st = h('select', { 'aria-label': 'Status for ' + a.company }, STATUSES.map(function (s) { return h('option', { value: s, text: s }); }));
      st.value = a.status;
      var tr;
      st.addEventListener('change', function () { a.status = st.value; tr.className = 'status-' + a.status; persist(); });
      var notes = h('input', { type: 'text', placeholder: 'Notes', 'aria-label': 'Notes for ' + a.company });
      notes.value = a.notes || '';
      notes.addEventListener('input', function () { a.notes = notes.value; persist(); });
      tr = h('tr', { class: 'status-' + a.status }, [
        h('td', { class: 'co', text: a.company || '—' }),
        h('td', { class: 'role' }, [h('a', { href: a.url, target: '_blank', rel: 'noopener', text: a.role || a.url })]),
        h('td', { class: 'date', text: new Date(a.firstFilled).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }),
        h('td', {}, [st]), h('td', {}, [notes]),
        h('td', {}, [h('button', { class: 'btn small quiet danger', type: 'button', text: 'Remove', 'aria-label': 'Remove ' + a.company, onclick: function () { apps.splice(apps.indexOf(a), 1); api.storage.local.set({ applications: apps }).then(function () { renderApps(); updateStatus(); }); } })])
      ]);
      return tr;
    });
    list.appendChild(h('div', { class: 'apps-wrap' }, [h('table', { class: 'apps' }, [
      h('thead', {}, [h('tr', {}, ['Company', 'Role', 'Filled', 'Status', 'Notes', ''].map(function (t) { return h('th', { text: t }); }))]),
      h('tbody', {}, rows)
    ])]));
  }
  function exportApps() {
    if (!apps.length) { toast('No applications to export yet.'); return; }
    var esc = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var csv = [['Company', 'Role', 'Link', 'First filled', 'Status', 'Notes']].concat(apps.map(function (a) {
      return [a.company, a.role, a.url, new Date(a.firstFilled).toISOString().slice(0, 10), a.status, a.notes];
    })).map(function (r) { return r.map(esc).join(','); }).join('\n');
    download('resumeflow-applications.csv', csv, 'text/csv');
  }
  function download(name, text, type) {
    var a = h('a', { href: URL.createObjectURL(new Blob([text], { type: type })), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------- saved answers ----------
  function renderAnswers() {
    var list = $('ans-list');
    list.textContent = '';
    var q = $('ans-search').value.trim().toLowerCase();
    var items = data.answers.filter(function (a) { return !q || (a.q + ' ' + a.a).toLowerCase().indexOf(q) !== -1; });
    if (!items.length) { list.appendChild(h('div', { class: 'empty', text: data.answers.length ? 'No saved answers match that search.' : 'No saved answers yet. When a form asks something your profile doesn\'t cover, answer it on the page and press "Save answers" in the panel.' })); return; }
    items.forEach(function (a) {
      var qi = h('input', { type: 'text', 'aria-label': 'Question' }); qi.value = a.q;
      var ai = h('textarea', { rows: 3, 'aria-label': 'Answer', placeholder: 'Your answer' }); ai.value = a.a;
      var persist = debounce(function () { a.q = qi.value; a.a = ai.value; a.t = Date.now(); P.saveAnswers(data.answers).then(function () { flashSaved(); updateStatus(); }); }, 450);
      qi.addEventListener('input', persist); ai.addEventListener('input', persist);
      list.appendChild(h('div', { class: 'ans' }, [qi, ai, h('div', { class: 'ans-meta' }, [
        h('span', { text: a.host ? 'Saved on ' + a.host : 'Added by you' }),
        h('button', { class: 'btn small quiet danger', type: 'button', text: 'Delete', onclick: function () {
          data.answers.splice(data.answers.indexOf(a), 1); P.saveAnswers(data.answers).then(function () { renderAnswers(); updateStatus(); toast('Answer deleted'); });
        } })
      ])]));
    });
  }

  // ---------- AI ----------
  // Edits here are a draft until "Save" is pressed, so a half-typed key or model never goes live.
  var aiDraft = null, aiDirty = false;
  function cloneAI(ai) { return JSON.parse(JSON.stringify(ai || { provider: 'none', keys: {}, baseUrls: {}, models: {} })); }
  function setDirty(on) {
    aiDirty = on;
    $('ai-save').disabled = !on;
    var st = $('ai-save-state');
    st.textContent = on ? 'Unsaved changes' : '';
    st.className = 'test-out ' + (on ? 'err' : '');
  }
  function renderAI() {
    aiDraft = cloneAI(data.settings.ai);
    ['keys', 'baseUrls', 'models'].forEach(function (k) { aiDraft[k] = aiDraft[k] || {}; });
    var sel = $('ai-provider');
    sel.textContent = '';
    RF.providers.PROVIDERS.forEach(function (p) { sel.appendChild(h('option', { value: p.id, text: p.name })); });
    sel.value = aiDraft.provider || 'none';
    refreshAIFields();
    setDirty(false);
  }
  function refreshAIFields() {
    var ai = aiDraft, id = ai.provider || 'none', p = RF.providers.getProvider(id);
    var none = p.kind === 'none';
    $('ai-key-wrap').hidden = none || (!p.needsKey && !p.local);
    $('ai-base-wrap').hidden = none || !p.local;
    $('ai-model-wrap').hidden = none;
    $('ai-test').hidden = none;
    setTestOut('', true);
    if (!none) {
      $('ai-key').value = (ai.keys && ai.keys[id]) || '';
      $('ai-key').placeholder = p.needsKey ? 'Paste your API key' : 'Optional, only if your server needs one';
      var help = $('ai-key-help'); help.textContent = '';
      if (p.keyUrl) { help.appendChild(document.createTextNode('Get a key at ')); help.appendChild(h('a', { href: p.keyUrl, target: '_blank', rel: 'noopener', text: p.keyUrl.replace(/^https:\/\//, '') })); help.appendChild(document.createTextNode('. It is stored only in this browser.')); }
      $('ai-base').value = (ai.baseUrls && ai.baseUrls[id]) || p.baseUrl || '';
      $('ai-base').placeholder = p.baseUrl || 'http://localhost:8080/v1';
      $('ai-base-help').textContent = p.id === 'ollama' ? 'Ollama\'s default address. Don\'t skip the OLLAMA_ORIGINS step in the laptop guide.' : p.id === 'lmstudio' ? 'LM Studio\'s default server address.' : 'Base URL of an OpenAI-compatible server, ending in /v1.';
      $('ai-model').value = (ai.models && ai.models[id]) || p.defaultModel || '';
      $('ai-model-help').textContent = p.hint || (p.local ? 'Press "Load models" to list the models on your computer.' : 'The default works. "Load models" lists everything your key can use.');
      showModelList([]);
    }
    refreshConsent();
  }
  async function refreshConsent() {
    var cfg = RF.providers.resolve(aiDraft || data.settings.ai);
    $('ai-consent').hidden = !(RF.providers.sendsOffDevice(cfg) && (await RF.providers.hasConsent()) === false);
  }
  function currentAI() {
    var ai = aiDraft, id = ai.provider;
    ai.keys[id] = $('ai-key').value.trim(); ai.baseUrls[id] = $('ai-base').value.trim(); ai.models[id] = $('ai-model').value.trim();
    return ai;
  }
  // Loaded models go in a real dropdown that always lists all of them (the old suggestion list only
  // showed names matching what was already typed, so the box had to be cleared to see the others).
  // "Type a model name…" at the end brings back the text box for a model that is not listed.
  var TYPE_OWN = '__type_own__';
  function showModelList(models) {
    var pick = $('ai-model-pick'), box = $('ai-model'), cur = box.value.trim();
    pick.textContent = '';
    if (!models.length) { pick.hidden = true; box.hidden = false; return; }
    var list = models.slice();
    if (cur && list.indexOf(cur) === -1) list.unshift(cur);
    list.forEach(function (m) { pick.appendChild(h('option', { value: m, text: m })); });
    pick.appendChild(h('option', { value: TYPE_OWN, text: 'Type a model name…' }));
    pick.value = cur && list.indexOf(cur) !== -1 ? cur : list[0];
    pick.hidden = false; box.hidden = true;
  }
  function setTestOut(t, ok) { var o = $('ai-test-out'); o.textContent = t; o.className = 'test-out ' + (t ? (ok ? 'ok' : 'err') : ''); }
  async function saveAI() {
    currentAI();
    data.settings.ai = cloneAI(aiDraft);
    await saveSettings();
    setDirty(false);
    refreshConsent(); renderResume();
    var st = $('ai-save-state'); st.textContent = 'Saved'; st.className = 'test-out ok';
  }
  function setupAI() {
    $('ai-provider').addEventListener('change', function () { currentAI(); aiDraft.provider = this.value; refreshAIFields(); setDirty(true); });
    ['ai-key', 'ai-base', 'ai-model'].forEach(function (id) { $(id).addEventListener('input', function () { currentAI(); setDirty(true); }); });
    $('ai-model-pick').addEventListener('change', function () {
      if (this.value === TYPE_OWN) { this.hidden = true; var box = $('ai-model'); box.hidden = false; box.value = ''; box.focus(); }
      else $('ai-model').value = this.value;
      currentAI(); setDirty(true);
    });
    $('ai-save').addEventListener('click', function () { saveAI(); });
    window.addEventListener('beforeunload', function (e) { if (aiDirty) { e.preventDefault(); e.returnValue = ''; } });
    $('ai-consent-btn').addEventListener('click', function () { RF.providers.requestConsent().then(refreshConsent); });
    $('ai-key-show').addEventListener('click', function () { var k = $('ai-key'); k.type = k.type === 'password' ? 'text' : 'password'; this.textContent = k.type === 'password' ? 'Show' : 'Hide'; });
    $('ai-load').addEventListener('click', async function () {
      var b = this; b.disabled = true; b.textContent = 'Loading…';
      try {
        var res = await send({ type: 'RF_LIST_MODELS', ai: currentAI(), providerId: aiDraft.provider });
        if (res.models.length && !$('ai-model').value.trim()) { $('ai-model').value = res.models[0]; currentAI(); setDirty(true); }
        showModelList(res.models);
        setTestOut(res.models.length ? res.models.length + ' models found. Pick one in the Model list, then press Save.' : 'No models found. For Ollama, run "ollama pull llama3.1:8b" first.', !!res.models.length);
      } catch (e) { setTestOut(e.message, false); }
      b.disabled = false; b.textContent = 'Load models';
    });
    $('ai-test').addEventListener('click', async function () {
      var b = this; b.disabled = true; b.textContent = 'Testing…';
      setTestOut('', true);
      try {
        var r = await send({ type: 'RF_TEST_PROVIDER', ai: currentAI(), providerId: aiDraft.provider });
        setTestOut((r.ok ? 'Working. ' + r.model + ' answered in ' + (r.ms / 1000).toFixed(1) + ' s.' : 'Connected, but the model didn\'t reply in the expected format. Try a larger model.') + (aiDirty ? ' Press Save to use it.' : ''), r.ok);
      } catch (e) { setTestOut(e.message, false); }
      b.disabled = false; b.textContent = 'Test connection';
    });
  }

  // ---------- behaviour ----------
  function setupBehaviour() {
    ['useAI', 'autoNext', 'addEntries', 'attachResume', 'trackApplications', 'showPanel', 'overwrite'].forEach(function (k) {
      var el = $('set-' + k);
      el.checked = k === 'overwrite' ? !!data.settings.fill[k] : data.settings.fill[k] !== false;
      el.addEventListener('change', function () { data.settings.fill[k] = el.checked; saveSettings(); });
    });
    var isFirefox = /firefox/i.test(navigator.userAgent);
    $('shortcut-where').textContent = isFirefox ? 'about:addons, then the gear menu, Manage Extension Shortcuts' : 'chrome://extensions/shortcuts';
    api.commands.getAll().then(function (c) { var f = c.filter(function (x) { return x.name === 'fill-form'; })[0]; if (f && f.shortcut) $('shortcut-txt').textContent = f.shortcut; }).catch(function () {});
  }

  // ---------- backup ----------
  function setupBackup() {
    $('export').addEventListener('click', function () {
      var settings = JSON.parse(JSON.stringify(data.settings));
      if (!$('export-keys').checked) settings.ai.keys = {};
      download('resumeflow-backup.json', JSON.stringify({ app: 'ResumeFlow', version: 3, exportedAt: new Date().toISOString(), profile: data.profile, answers: data.answers, applications: apps, settings: settings }, null, 2), 'application/json');
    });
    $('import').addEventListener('change', function (e) {
      var file = e.target.files[0]; if (!file) return;
      var r = new FileReader();
      r.onload = async function () {
        try {
          var j = JSON.parse(r.result);
          var profile, answers = [], settings = null, imported = [];
          if (j.app === 'ResumeFlow' && j.profile) { profile = j.profile; answers = j.answers || []; settings = j.settings || null; imported = j.applications || []; }
          else if (j.personal && (j.education || j.experience)) profile = P.migrateV2(j, null).profile;
          else throw new Error('This isn\'t a ResumeFlow backup file.');
          if (!confirm('Replace your current profile with the one in "' + file.name + '"?')) return;
          data.profile = P.merge(P.defaults(), profile);
          await P.saveProfile(data.profile);
          if (answers.length) { data.answers = answers; await P.saveAnswers(answers); }
          if (imported.length) { apps = imported; await api.storage.local.set({ applications: apps }); }
          if (settings) {
            var keep = data.settings.ai.keys;
            data.settings = P.merge(P.defaultSettings(), settings);
            if (!Object.keys(data.settings.ai.keys || {}).length) data.settings.ai.keys = keep;
            await P.saveSettings(data.settings);
          }
          renderAll(); toast('Backup imported');
        } catch (err) { toast('Import failed: ' + err.message, true); }
      };
      r.readAsText(file);
      e.target.value = '';
    });
    $('reset').addEventListener('click', async function () {
      if (!confirm('Delete your profile, saved answers, applications, resume file and AI keys from this browser? This can\'t be undone.')) return;
      await api.storage.local.clear();
      data = await P.loadAll(); apps = []; reports = [];
      renderAll(); toast('All data deleted');
    });
  }

  // ---------- reports ----------
  function renderReports() {
    var list = $('rep-list'); list.textContent = '';
    if (!reports.length) { list.appendChild(h('div', { class: 'empty', text: 'No reports. Use "Report form" in the on-page panel when a form isn\'t filled well.' })); return; }
    reports.forEach(function (r, i) {
      var missed = r.fields.filter(function (f) { return f.result === 'manual' || f.result === 'not handled'; }).length;
      list.appendChild(h('div', { class: 'rep' }, [
        h('div', {}, [r.host + r.path, h('small', { text: new Date(r.at).toLocaleString() + ', ' + r.fields.length + ' fields, ' + missed + ' not filled' })]),
        h('button', { class: 'btn small quiet danger', type: 'button', text: 'Delete', onclick: function () { reports.splice(i, 1); api.storage.local.set({ reports: reports }).then(function () { renderReports(); updateStatus(); }); } })
      ]));
    });
  }
  function setupReports() {
    $('rep-export').addEventListener('click', function () {
      if (!reports.length) { toast('No reports to export.'); return; }
      download('resumeflow-form-reports.json', JSON.stringify(reports, null, 2), 'application/json');
    });
    $('rep-clear').addEventListener('click', async function () {
      if (!reports.length || !confirm('Delete all form reports?')) return;
      reports = []; await api.storage.local.set({ reports: [] }); renderReports(); updateStatus();
    });
  }

  // ---------- navigation ----------
  function setupNav() {
    var links = function () { return Array.prototype.slice.call(document.querySelectorAll('[data-nav]')); };
    // highlight the section whose heading most recently passed under the header
    var ticking = false;
    function spy() {
      ticking = false;
      var secs = document.querySelectorAll('.sheet > section, #profile-sections > section');
      var cur = secs[0] && secs[0].id;
      secs.forEach(function (s) { if (s.getBoundingClientRect().top <= 120) cur = s.id; });
      if (window.innerHeight + window.scrollY >= document.body.scrollHeight - 4) cur = secs[secs.length - 1].id;
      links().forEach(function (a) { a.classList.toggle('on', a.getAttribute('data-nav') === cur); });
    }
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
    spy();
    document.addEventListener('click', function (e) {
      var b = e.target.closest('.copy');
      if (!b) return;
      navigator.clipboard.writeText(b.parentElement.querySelector('code').textContent).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy'; }, 1200); });
    });
    if (location.hash) {
      var id = location.hash.slice(1) === 'profile' ? 'start' : location.hash.slice(1);
      setTimeout(function () { goTo(id); }, 60);
    }
  }

  function renderAll() {
    RF.theme.mount($('theme'), data.settings);
    renderProfile(); renderExperience(); renderResume(); renderAnswers(); renderAI(); renderApps(); renderReports(); updateStatus();
  }

  document.addEventListener('DOMContentLoaded', async function () {
    try {
      $('ver').textContent = 'v' + api.runtime.getManifest().version;
      data = await P.loadAll();
      var got = await api.storage.local.get(['applications', 'reports']);
      apps = Array.isArray(got.applications) ? got.applications : [];
      reports = Array.isArray(got.reports) ? got.reports : [];
      renderAll();
      setupResume(); setupAI(); setupBehaviour(); setupBackup(); setupReports(); setupNav();
      $('exp-add').addEventListener('click', function () {
        data.profile.experience.unshift({ company: '', title: '', location: '', start: '', end: '', current: !data.profile.experience.some(function (x) { return x.current; }), description: '' });
        renderExperience(); scheduleSave();
        var first = document.querySelector('#exp-list input'); if (first) first.focus();
      });
      $('apps-export').addEventListener('click', exportApps);
      $('ans-search').addEventListener('input', renderAnswers);
      $('ans-add').addEventListener('click', function () {
        data.answers.unshift({ q: '', a: '', t: Date.now() });
        $('ans-search').value = '';
        renderAnswers();
        var first = document.querySelector('#ans-list .ans input');
        if (first) { first.placeholder = 'Question, as forms ask it'; first.focus(); }
      });
      // reflect changes made in other tabs (new applications, saved answers from the panel)
      api.storage.onChanged.addListener(function (ch) {
        if (ch.applications) { apps = ch.applications.newValue || []; renderApps(); updateStatus(); }
        if (ch.reports) { reports = ch.reports.newValue || []; renderReports(); updateStatus(); }
        if (ch.answers && document.activeElement && !document.activeElement.closest('#ans-list')) { data.answers = ch.answers.newValue || []; renderAnswers(); updateStatus(); }
      });
    } catch (e) {
      document.body.prepend(h('div', { class: 'notice error', text: 'Could not load your ResumeFlow data: ' + e.message }));
    }
  });
})();
