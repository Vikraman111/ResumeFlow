// ResumeFlow fill pipeline (runs in every frame it is injected into).
// Order: profile rules -> saved answers -> AI (only for leftover questions) -> ask the user.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};
  var M, D;

  var state = RF.state = RF.state || { running: false, items: [], refs: {}, data: null };

  // Fill dependent fields first (country before state, state before city...)
  var ORDER = ['countryCode', 'address.current.country', 'address.permanent.country', 'address.current.state', 'address.permanent.state', 'address.current.district', 'address.permanent.district', 'address.current.city', 'address.permanent.city'];
  function orderOf(key) { var i = ORDER.indexOf(key); return i === -1 ? ORDER.length : i; }

  function display(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').slice(0, 120); }

  // Apply a value to a field. Returns { ok, shown }.
  async function apply(ref, d, values, numeric) {
    var kind = ref.kind;
    if (kind === 'text' || kind === 'textarea' || kind === 'date') {
      var v = values[0];
      if (!M.isFilledValue(v)) return { ok: false };
      if (d.options && d.options.length) { // datalist
        var di = M.matchOption(d.options, values, numeric);
        if (di !== -1) v = d.options[di].value || d.options[di].text;
      }
      D.typeInto(ref.el, String(v));
      return { ok: true, shown: String(v) };
    }
    if (kind === 'select') {
      if (d.options.filter(function (o) { return o.value; }).length <= 1) {
        await D.waitForSelectOptions(ref.el, 2000);
        d.options = Array.prototype.map.call(ref.el.options, function (o) { return { value: o.value, text: D.clean(o.text) }; });
      }
      var idx = M.matchOption(d.options, values, numeric);
      if (idx === -1) return { ok: false };
      D.selectOption(ref.el, idx);
      return { ok: true, shown: d.options[idx].text };
    }
    if (kind === 'radio') {
      var ri = M.matchOption(d.options, values, numeric);
      if (ri === -1) return { ok: false };
      var ok = D.setChecked(ref.members[ri], true);
      return { ok: ok, shown: d.options[ri].text };
    }
    if (kind === 'checkbox') {
      var want = /^(true|yes|1|y)$/i.test(String(values[0]));
      var ok2 = D.setChecked(ref.el, want);
      return { ok: ok2, shown: want ? 'Checked' : 'Unchecked' };
    }
    if (kind === 'checkboxGroup') {
      var picked = [];
      values.forEach(function (val) {
        var ci = M.matchOption(d.options, [val]);
        if (ci !== -1 && picked.indexOf(ci) === -1) picked.push(ci);
      });
      if (!picked.length && numeric) { var ni = M.matchOption(d.options, [], numeric); if (ni !== -1) picked.push(ni); }
      if (!picked.length) return { ok: false };
      picked.forEach(function (i) { D.setChecked(ref.members[i], true); });
      return { ok: true, shown: picked.map(function (i) { return d.options[i].text; }).join(', ') };
    }
    if (kind === 'combobox') {
      var okc = await D.fillCombobox(ref.el, values, numeric);
      return { ok: okc, shown: okc ? (D.currentValue(ref) || values[0] || '') : '' };
    }
    return { ok: false };
  }

  function isResumeInput(d, fileCount) {
    var t = M.norm([d.label, d.name, d.id, d.placeholder, d.context].join(' '));
    if (/cover ?letter|photo|picture|image|avatar|signature|certificate|transcript|marksheet|id proof|aadha|pan card/.test(M.norm(d.label + ' ' + d.name + ' ' + d.id))) return false;
    if (/resume|\bcv\b|curriculum/.test(t)) return true;
    var acc = (d.accept || '').toLowerCase();
    return fileCount === 1 && (!acc || /pdf|doc|application/.test(acc));
  }

  function aiTypeOf(d) {
    if (d.kind === 'radio') return 'single choice';
    if (d.kind === 'select') return d.multiple ? 'multiple choice' : 'single choice';
    if (d.kind === 'checkboxGroup') return 'multiple choice';
    if (d.kind === 'checkbox') return 'yes/no checkbox';
    if (d.kind === 'combobox') return 'dropdown (type to search)';
    if (d.kind === 'textarea') return 'long text';
    if (d.kind === 'date') return 'date (YYYY-MM-DD)';
    return d.inputType === 'number' ? 'number' : 'short text';
  }

  async function sendBg(msg) {
    var res = await RF.api.runtime.sendMessage(msg);
    if (!res) throw new Error('No response from ResumeFlow background.');
    if (res.error) throw new Error(res.error);
    return res;
  }

  async function fill(opts) {
    M = RF.matcher; D = RF.dom;
    M.isFilledValue = function (v) { return v !== undefined && v !== null && String(v).trim() !== ''; };
    if (state.running) return { busy: true };
    state.running = true;
    try {
      return await fillInner(opts || {});
    } finally {
      state.running = false;
    }
  }

  async function fillInner(opts) {
    var data = await RF.profile.loadAll();
    state.data = data;
    var settings = data.settings, P = data.profile;
    var scanned = D.scan();
    var descs = scanned.descs;
    if (!descs.length) return { fields: 0 };
    if (opts.top !== false) RF.ui.toast('ResumeFlow: filling ' + descs.length + ' fields…', 'info', 2500);

    var overwrite = !!settings.fill.overwrite;
    var keep = state.items.filter(function (i) { return i.source !== 'manual' && scanned.els[i.uid]; });
    var keepIds = {};
    keep.forEach(function (i) { keepIds[i.uid] = true; });
    var items = [];
    var stats = { fields: descs.length, filled: 0, profile: 0, saved: 0, ai: 0, resume: 0, needs: 0, skippedExisting: 0, aiError: '' };

    // 1. classify
    var work = [];
    var fileDescs = descs.filter(function (d) { return d.kind === 'file'; });
    descs.forEach(function (d) {
      var ref = scanned.els[d.uid];
      if (keepIds[d.uid]) return; // already handled in a previous run on this page
      if (M.isSensitive(d)) return;
      var hasVal = M.isFilledValue(D.currentValue(ref));
      if (d.kind === 'file') {
        if (!hasVal && settings.fill.attachResume && data.resumeFile && isResumeInput(d, fileDescs.length)) work.push({ d: d, ref: ref, key: 'resume' });
        return;
      }
      if (hasVal && !overwrite) { stats.skippedExisting++; return; }
      var c = M.classify(d);
      work.push({ d: d, ref: ref, key: c ? c.key : null, score: c ? c.score : 0 });
    });

    var keys = {};
    work.forEach(function (w) { if (w.key) keys[w.key] = (keys[w.key] || 0) + 1; });
    var ctx = {
      hasLine2: !!(keys['address.current.line2'] || keys['address.permanent.line2']),
      hasCity: !!(keys['address.current.city'] || keys['address.permanent.city']),
      hasPin: !!(keys['address.current.pin'] || keys['address.permanent.pin']),
      hasCountryCode: !!keys.countryCode,
      expHasMonthsField: work.some(function (w) { return w.key === 'career.exp' && /month/i.test(w.d.label) && !/year/i.test(w.d.label); }),
      expHasYearsField: work.some(function (w) { return w.key === 'career.exp' && /year|yrs/i.test(w.d.label) && !/month/i.test(w.d.label); })
    };
    work.sort(function (a, b) { return orderOf(a.key) - orderOf(b.key); });

    // 2. profile rules
    var leftovers = [];
    for (var i = 0; i < work.length; i++) {
      var w = work[i];
      var snap = D.snapshot(w.ref);
      if (w.key === 'resume') {
        try {
          if (D.attachFile(w.ref.el, data.resumeFile)) {
            items.push({ uid: w.d.uid, label: w.d.label || 'Resume upload', value: data.resumeFile.name, source: 'resume', canUndo: true, snap: snap });
            D.highlight(w.ref, 'resume'); stats.resume++;
          }
        } catch (e) { /* site blocks programmatic files — user uploads manually */ }
        continue;
      }
      var res = w.key ? M.resolve(w.key, w.d, P, ctx) : null;
      if (res) {
        var r = await apply(w.ref, w.d, res.values, res.numeric);
        if (r.ok) {
          items.push({ uid: w.d.uid, label: w.d.label, value: display(r.shown), source: 'profile', key: w.key, canUndo: true, snap: snap });
          D.highlight(w.ref, 'profile'); stats.profile++;
          if (w.ref.kind === 'select' && /country/.test(w.key)) await D.sleep(400); // let dependent lists load
          continue;
        }
      }
      leftovers.push(w);
    }

    // 3. saved answers (exact / near-exact question match)
    var stillOpen = [];
    for (var j = 0; j < leftovers.length; j++) {
      var lw = leftovers[j];
      var ans = M.looksLikeQuestion(lw.d) || lw.d.label ? M.matchAnswer(lw.d.label, data.answers) : null;
      if (ans) {
        var snap2 = D.snapshot(lw.ref);
        var r2 = await apply(lw.ref, lw.d, [ans.a]);
        if (r2.ok) {
          items.push({ uid: lw.d.uid, label: lw.d.label, value: display(r2.shown), source: 'saved', canUndo: true, canSave: false, snap: snap2 });
          D.highlight(lw.ref, 'saved'); stats.saved++;
          continue;
        }
      }
      stillOpen.push(lw);
    }

    // 4. AI — only for real questions the rules could not answer
    var cfg = RF.providers.resolve(settings.ai);
    var aiCandidates = stillOpen.filter(function (w) {
      return w.d.label && w.d.label.length >= 3 && M.looksLikeQuestion(w.d) && !(w.d.kind === 'checkbox' && /agree|accept|consent|terms|privacy|confirm|declare|certify|acknowledge/i.test(w.d.label));
    });
    var aiAnswered = {};
    if (settings.fill.useAI && RF.providers.isReady(cfg) && aiCandidates.length) {
      RF.ui.toast('Asking ' + cfg.name.replace(/\s*\(.*\)/, '') + ' about ' + aiCandidates.length + ' question' + (aiCandidates.length > 1 ? 's' : '') + '…', 'info', 8000);
      try {
        var questions = aiCandidates.slice(0, 30).map(function (w) {
          var q = { id: w.d.uid, question: w.d.label, type: aiTypeOf(w.d) };
          if (w.d.options && w.d.options.length) q.options = w.d.options.filter(function (o) { return o.text && !/^(select|choose|--|please)/i.test(o.text); }).slice(0, 40).map(function (o) { return o.text; });
          if (w.d.maxLength) q.maxLength = w.d.maxLength;
          if (w.d.section) q.section = w.d.section;
          return q;
        });
        var resp = await sendBg({ type: 'RF_AI_ANSWER', questions: questions, page: { title: document.title.slice(0, 120), host: location.hostname } });
        aiAnswered = resp.answers || {};
      } catch (e) {
        stats.aiError = e.message || String(e);
      }
    }
    for (var k = 0; k < stillOpen.length; k++) {
      var ow = stillOpen[k];
      var a = aiAnswered[ow.d.uid];
      if (M.isFilledValue(a)) {
        var snap3 = D.snapshot(ow.ref);
        var r3 = await apply(ow.ref, ow.d, Array.isArray(a) ? a.map(String) : [String(a)]);
        if (r3.ok) {
          items.push({ uid: ow.d.uid, label: ow.d.label, value: display(r3.shown), source: 'ai', canUndo: true, canSave: true, snap: snap3 });
          D.highlight(ow.ref, 'ai'); stats.ai++;
          continue;
        }
      }
      // 5. Ask the user — only for fields that matter (labelled, or required)
      if ((ow.d.label && ow.d.label.length >= 2) || ow.d.required) {
        if (ow.d.kind === 'checkbox' && !ow.d.required) continue;
        var hint = ow.d.required ? 'Required — fill this in on the page' : 'Fill this in on the page';
        items.push({ uid: ow.d.uid, label: ow.d.label || ow.d.placeholder || ow.d.name, source: 'manual', canSave: M.looksLikeQuestion(ow.d) || ow.d.kind !== 'text', hint: hint });
        D.highlight(ow.ref, 'manual');
        stats.needs++;
      }
    }

    // merge with the previous run (multi-step forms keep their history)
    // list in page order (ids are assigned in DOM order), not in fill order
    var num = function (it) { return parseInt(String(it.uid).slice(1), 10) || 0; };
    state.items = keep.concat(items).sort(function (x, y) { return num(x) - num(y); });
    state.refs = Object.assign({}, state.refs, scanned.els);
    stats.filled = stats.profile + stats.saved + stats.ai + stats.resume;

    if (settings.fill.showPanel !== false && (state.items.length || stats.fields)) showPanel(stats);
    var msg = 'Filled ' + stats.filled + ' field' + (stats.filled === 1 ? '' : 's') + (stats.needs ? ' · ' + stats.needs + ' need you' : '') + (stats.skippedExisting ? ' · kept ' + stats.skippedExisting + ' you already filled' : '');
    RF.ui.toast(stats.aiError ? msg + ' · AI: ' + stats.aiError : msg, stats.aiError ? 'warn' : 'success', stats.aiError ? 9000 : 3500);
    return stats;
  }

  function panelStats() {
    var s = { filled: 0, saved: 0, ai: 0, needs: 0 };
    state.items.forEach(function (i) {
      if (i.source === 'manual') s.needs++;
      else if (i.source !== 'undone') s.filled++;
      if (i.source === 'saved') s.saved++;
      if (i.source === 'ai') s.ai++;
    });
    return s;
  }

  function showPanel(runStats) {
    var s = panelStats();
    if (runStats && runStats.aiError) s.note = 'AI skipped: ' + runStats.aiError;
    else if (runStats && runStats.skippedExisting) s.note = 'Kept ' + runStats.skippedExisting + ' value(s) that were already filled. Turn on "Overwrite" in Settings to replace them.';
    RF.ui.showPanel({ items: state.items, stats: s, handlers: handlers });
  }

  async function saveAnswer(item) {
    var ref = state.refs[item.uid];
    var val = RF.dom.currentValue(ref);
    if (!RF.matcher.isFilledValue(val) || !item.label) return false;
    var data = await RF.profile.loadAll();
    var answers = data.answers.filter(function (a) { return RF.matcher.norm(a.q) !== RF.matcher.norm(item.label); });
    answers.unshift({ q: item.label, a: String(val).slice(0, 4000), t: Date.now(), host: location.hostname });
    await RF.profile.saveAnswers(answers.slice(0, 500));
    return true;
  }

  var handlers = {
    close: function () {
      RF.ui.closePanel();
      RF.dom.unhighlightAll();
    },
    focus: function (item) { var ref = state.refs[item.uid]; if (ref) RF.dom.focusField(ref); },
    undo: function (item) {
      var ref = state.refs[item.uid];
      if (ref && RF.dom.restore(ref, item.snap)) {
        item.source = 'undone'; item.canSave = false;
        RF.dom.unhighlight(ref);
      }
      showPanel();
    },
    undoAll: function () {
      state.items.slice().reverse().forEach(function (it) {
        if (it.source === 'manual' || it.source === 'undone') return;
        var ref = state.refs[it.uid];
        if (ref && RF.dom.restore(ref, it.snap)) it.source = 'undone';
      });
      RF.dom.unhighlightAll();
      showPanel();
      RF.ui.toast('Undid ResumeFlow changes on this page.', 'info');
    },
    save: function (item) { return saveAnswer(item).then(function (ok) { if (!ok) RF.ui.toast('Type an answer on the page first, then save it.', 'warn'); return ok; }); },
    saveAll: async function () {
      var n = 0;
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if ((it.source === 'manual' || it.source === 'ai') && it.canSave !== false) { if (await saveAnswer(it)) n++; }
      }
      RF.ui.toast(n ? 'Saved ' + n + ' answer' + (n > 1 ? 's' : '') + ' — they will be reused on other forms.' : 'No typed answers to save yet.', n ? 'success' : 'info');
      return n;
    },
    fillAgain: function () { fill({}).then(function (s) { if (s && s.fields === 0) { showPanel(); RF.ui.toast('No new fields found on this step.', 'info'); } }); }
  };

  function clear() {
    RF.ui.closePanel();
    RF.dom.unhighlightAll();
    state.items = []; state.refs = {};
    return { cleared: true };
  }

  RF.run = async function (cmd) {
    cmd = cmd || {};
    try {
      if (cmd.type === 'fill') return await fill({ top: cmd.top });
      if (cmd.type === 'scan') { var s = RF.dom.scan(); return { fields: s.descs.length }; }
      if (cmd.type === 'clear') return clear();
      if (cmd.type === 'toast') { RF.ui.toast(cmd.message, cmd.level || 'info', cmd.ms); return { ok: true }; }
      return { ok: true };
    } catch (e) {
      return { error: (e && e.message) || String(e) };
    }
  };
})(globalThis);
