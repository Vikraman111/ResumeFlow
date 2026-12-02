// ResumeFlow fill pipeline (runs in every frame it is injected into).
// Order: profile rules -> saved answers -> AI (only for leftover questions) -> ask the user.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};
  var M, D;

  var state = RF.state = RF.state || { running: false, items: [], refs: {}, seen: {}, asked: {}, data: null, observer: null, armedUntil: 0, tracked: false };
  state.asked = state.asked || {};

  // Fill dependent fields first (country before state, state before city...)
  var ORDER = ['countryCode', 'address.current.country', 'address.permanent.country', 'address.current.state', 'address.permanent.state', 'address.current.district', 'address.permanent.district', 'address.current.city', 'address.permanent.city'];
  function orderOf(key) { var i = ORDER.indexOf(key); return i === -1 ? ORDER.length : i; }
  function uidNum(uid) { return parseInt(String(uid).slice(1), 10) || 0; }
  function display(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').slice(0, 120); }
  function filled(v) { return v !== undefined && v !== null && String(v).trim() !== ''; }

  // Apply a value to a field. Returns { ok, shown }.
  async function apply(ref, d, values, numeric) {
    var kind = ref.kind;
    if (d.datePart) {
      values = M.datePartValues(values[0], d.datePart);
      numeric = null;
      if (!values.length) return { ok: false };
    }
    if (kind === 'text' && d.prompt) { // Workday-style "type, press Enter, pick" box
      var list = values.length === 1 && d.multi ? String(values[0]).split(/\s*[,;]\s*/) : values;
      var got = await D.fillPrompt(ref.el, list.filter(filled), d.multi);
      return { ok: got.length > 0, shown: got.join(', ') };
    }
    if (kind === 'text' || kind === 'textarea' || kind === 'date') {
      var v = values[0];
      if (!filled(v)) return { ok: false };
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
      if (ref.box && !(await D.syncWidget(ref, d.options[idx].text))) return { ok: false };
      return { ok: true, shown: d.options[idx].text };
    }
    if (kind === 'radio') {
      var ri = M.matchOption(d.options, values, numeric);
      if (ri === -1) return { ok: false };
      return { ok: D.setChecked(ref.members[ri], true), shown: d.options[ri].text };
    }
    if (kind === 'checkbox') {
      var want = /^(true|yes|1|y)$/i.test(String(values[0]));
      return { ok: D.setChecked(ref.el, want), shown: want ? 'Ticked' : 'Left unticked' };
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
    var own = M.norm([d.label, d.name, d.id, d.attrs].join(' '));
    if (/cover ?letter|photo|picture|image|avatar|signature|certificate|transcript|marksheet|id proof|aadha|pan card/.test(own)) return false;
    if (/resume|\bcv\b|curriculum/.test(M.norm(own + ' ' + d.placeholder + ' ' + d.context))) return true;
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

  // ---------- page context ----------
  // Job description text, so AI answers ("Why this role?") fit the actual job.
  function jobDescription() {
    var sel = '[class*="description" i], [id*="description" i], [data-automation-id="jobPostingDescription"], [class*="job-details" i], [class*="jobDetail" i], article, section, main';
    var best = null, bestScore = 0;
    document.querySelectorAll(sel).forEach(function (n) {
      if (n.closest('#' + D.HOST_ID) || n.querySelector('input, textarea, select')) return;
      var t = (n.innerText || '').trim();
      if (t.length < 250 || t.length > 12000) return;
      var hits = (t.match(/responsibilit|requirement|qualification|what you('ll| will) (do|bring)|about the role|job description|skills|experience|you will/gi) || []).length;
      var score = hits * 1000 - Math.abs(t.length - 2500) / 10;
      if (hits >= 2 && score > bestScore) { bestScore = score; best = t; }
    });
    return best ? best.replace(/\n{3,}/g, '\n\n').slice(0, 3500) : '';
  }

  function guessCompany() {
    var meta = document.querySelector('meta[property="og:site_name"]');
    if (meta && meta.content && !/workday|greenhouse|lever|linkedin|naukri|indeed|darwinbox|keka|zoho|smartrecruiters|icims|successfactors|ashby/i.test(meta.content)) return meta.content.trim().slice(0, 60);
    var h = location.hostname.replace(/^www\./, '');
    var parts = location.pathname.split('/').filter(Boolean);
    if (/myworkdayjobs\.com$/.test(h)) return cap(h.split('.')[0]);
    if (/(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com|workable\.com)$/.test(h) && parts[0]) return cap(parts[0].replace(/[-_]/g, ' '));
    if (/(darwinbox|keka|zohorecruit|freshteam|icims)\./.test(h)) return cap(h.split('.')[0]);
    var bits = h.split('.');
    return cap(bits.length > 2 ? bits[bits.length - 2] : bits[0]);
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function guessRole() {
    var h1 = document.querySelector('h1');
    var t = h1 && h1.innerText.trim();
    if (t && t.length <= 120) return t;
    return (document.title || '').split(/[|\-–—]/)[0].trim().slice(0, 120);
  }

  // ---------- repeated sections ----------
  // Number repeated work / education blocks in page order so entry #2 gets the second job.
  // Page order. Not the order we first met each field: fields that unlock late (iCIMS job blocks)
  // are met last, and numbering blocks by that put job 2's City into a "job 3" that doesn't exist.
  function elOf(w) { var r = w.ref || {}; return r.el || (r.members && r.members[0]) || r.box || null; }
  function byPage(a, b) {
    var x = elOf(a), y = elOf(b);
    if (x && y && x !== y) {
      var pos = x.compareDocumentPosition(y);
      if (!(pos & Node.DOCUMENT_POSITION_DISCONNECTED)) return pos & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    }
    return uidNum(a.d.uid) - uidNum(b.d.uid);
  }
  function assignGroups(list) {
    var groups = { exp: 0, edu: 0 };
    var seen = { exp: {}, edu: {} }, idx = { exp: -1, edu: -1 };
    list.slice().sort(byPage).forEach(function (w) {
      if (!w.key) return;
      var fam = /^exp\./.test(w.key) ? 'exp' : /^edu\.auto\./.test(w.key) ? 'edu' : null;
      if (!fam) return;
      var k = w.key + '|' + (w.d.datePart || '');
      if (idx[fam] === -1 || seen[fam][k]) { idx[fam]++; seen[fam] = {}; }
      seen[fam][k] = 1;
      w.d.groupIndex = idx[fam];
      groups[fam] = idx[fam] + 1;
    });
    return groups;
  }

  var ADD_RE = {
    exp: /^\+?\s*add\b.*\b(experience|employment|job|position|work history|internship|company)\b|^\+?\s*add (another|more|new)\s*$/i,
    edu: /^\+?\s*add\b.*\b(education|qualification|degree|school)\b/i
  };
  var HEAD_RE = {
    exp: /work experience|employment|professional experience|work history|career history|internships?|^experience$/i,
    edu: /education|academic|qualification/i
  };
  function findAddButton(fam, anchorEl) {
    var cands = Array.prototype.filter.call(document.querySelectorAll('button, [role="button"], a'), function (b) {
      if (b.closest('#' + D.HOST_ID) || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      var own = D.clean(b.innerText || b.textContent || ''), aria = D.clean(b.getAttribute('aria-label') || '');
      var t = D.clean((own + ' ' + aria).trim());
      if (!t || t.length > 60) return false;
      var plainAdd = /^\+?\s*add\s*\+?$/i.test(own) || (!own && /^add$/i.test(aria));
      // "Add" alone (Workday): accept when its aria-label or the section heading above it names the section
      var underHeading = HEAD_RE[fam].test(D.sectionHeading(b) || '');
      var ok = ADD_RE[fam].test(t) || (plainAdd && (ADD_RE[fam].test(aria) || underHeading));
      if (!ok) return false;
      // with no block to anchor on, a bare "Add another" could belong to anything
      if (!anchorEl && /^\+?\s*add (another|more|new)\s*$/i.test(t) && !underHeading) return false;
      var r = b.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    if (!cands.length) return null;
    if (!anchorEl) return cands[0];
    // the button closest after the last entry of that section
    cands.sort(function (a, b) {
      var pa = anchorEl.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING ? 0 : 1;
      var pb = anchorEl.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? 0 : 1;
      return pa - pb;
    });
    return cands[0];
  }

  // ---------- main fill ----------
  async function fill(opts) {
    M = RF.matcher; D = RF.dom;
    if (state.running) return { busy: true };
    state.running = true;
    try {
      opts = opts || {};
      var stats = await fillInner(opts, 0);
      if (stats && stats.fields && !opts.noSettle) await settle(opts, stats);
      return stats;
    } finally {
      state.running = false;
    }
  }

  // Many forms keep building after our first pass: a new job block's dropdowns attach a moment
  // later, a State list reloads after Country, a section re-renders and drops what was typed.
  // Wait for the page to go quiet, then do the "second press" ourselves: refill anything empty
  // that the profile can answer, including values the site cleared. Up to 4 rounds while each one
  // still fills something (a Country can unlock State, which can unlock City).
  async function settle(opts, stats) {
    var late = 0;
    for (var round = 0; round < 4; round++) { // stops as soon as a round changes nothing
      await D.waitQuiet(700, 4000);
      var lost = dropLost();
      var next = await fillInner({ top: opts.top, auto: true, verify: true }, 1);
      late += next.filled || 0;
      ['filled', 'profile', 'saved', 'ai', 'resume'].forEach(function (s) { stats[s] += next[s] || 0; });
      if (next.aiError && !stats.aiError) stats.aiError = next.aiError;
      if (!next.filled && !lost) break;
    }
    if (late) RF.ui.toast('Filled ' + late + ' more field' + (late === 1 ? '' : 's') + ' that loaded late', 'success', 3500);
  }
  // Forget filled rows whose field the site removed or emptied, so the next pass fills them again.
  function dropLost() {
    var n = 0;
    state.items = state.items.filter(function (it) {
      if (it.source === 'manual' || it.source === 'resume' || it.source === 'undone') return true;
      var ref = state.refs[it.uid];
      var el = ref && (ref.el || (ref.members && ref.members[0]));
      if (!el || !el.isConnected) { n++; return false; }
      if (ref.kind === 'radio' || ref.kind === 'checkbox' || ref.kind === 'checkboxGroup') return true;
      if (ref.kind === 'text' && D.isPrompt(el, it.label)) return true; // picked values live in pills, the box is empty by design
      var gone = !filled(D.currentValue(ref)) || (ref.box && it.value && !D.widgetShows(ref.box, it.value));
      if (gone) { n++; D.unhighlight(ref); return false; }
      return true;
    });
    return n;
  }

  async function fillInner(opts, depth) {
    var data = await RF.profile.loadAll();
    state.data = data;
    var settings = data.settings, P = data.profile;
    var scanned = D.scan();
    var descs = scanned.descs;
    descs.forEach(function (d) { state.seen[d.uid] = true; });
    if (!descs.length) return { fields: 0 };
    if (opts.top !== false && !opts.auto && depth === 0) RF.ui.toast('Filling ' + descs.length + ' fields…', 'info', 2500);

    var overwrite = !!settings.fill.overwrite;
    var keep = state.items.filter(function (i) { return i.source !== 'manual' && scanned.els[i.uid]; });
    var keepIds = {};
    keep.forEach(function (i) { keepIds[i.uid] = true; });
    var items = [];
    var stats = { fields: descs.length, filled: 0, profile: 0, saved: 0, ai: 0, resume: 0, needs: 0, skippedExisting: 0, aiError: '' };

    // 1. classify everything (also already-filled fields, so repeated blocks are numbered right)
    var all = [];
    var fileDescs = descs.filter(function (d) { return d.kind === 'file'; });
    descs.forEach(function (d) {
      if (M.isSensitive(d)) return;
      var ref = scanned.els[d.uid];
      var c = d.kind === 'file' ? null : M.classify(d);
      all.push({ d: d, ref: ref, key: c ? c.key : null, score: c ? c.score : 0, hasVal: filled(D.currentValue(ref)) });
    });
    var groups = assignGroups(all);

    var work = [];
    all.forEach(function (w) {
      if (keepIds[w.d.uid]) return; // already handled in a previous run on this page
      if (w.d.kind === 'file') {
        if (!w.hasVal && settings.fill.attachResume && data.resumeFile && isResumeInput(w.d, fileDescs.length)) { w.key = 'resume'; work.push(w); }
        return;
      }
      if (w.hasVal && !overwrite) { stats.skippedExisting++; return; }
      work.push(w);
    });

    var keys = {};
    all.forEach(function (w) { if (w.key) keys[w.key] = (keys[w.key] || 0) + 1; });
    var ctx = {
      hasLine2: !!(keys['address.current.line2'] || keys['address.permanent.line2']),
      hasCity: !!(keys['address.current.city'] || keys['address.permanent.city']),
      hasPin: !!(keys['address.current.pin'] || keys['address.permanent.pin']),
      hasCountryCode: !!keys.countryCode,
      expHasMonthsField: all.some(function (w) { return w.key === 'career.exp' && /month/i.test(w.d.label) && !/year/i.test(w.d.label); }),
      expHasYearsField: all.some(function (w) { return w.key === 'career.exp' && /year|yrs/i.test(w.d.label) && !/month/i.test(w.d.label); })
    };
    work.sort(function (a, b) { return orderOf(a.key) - orderOf(b.key) || byPage(a, b); });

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
      if (res && w.d.itiWidget && /^contact\.(phone|altPhone)$/.test(w.key)) await D.setDialCountry(w.ref.el, 'in', '+91');
      if (res) {
        var r = await apply(w.ref, w.d, res.values, res.numeric);
        if (r.ok) {
          items.push({ uid: w.d.uid, label: labelFor(w.d), value: display(r.shown), source: 'profile', key: w.key, canUndo: true, snap: snap });
          D.highlight(w.ref, 'profile'); stats.profile++;
          if (w.ref.kind === 'select' && /country/i.test(w.key)) await D.waitQuiet(400, 2000); // let the State list reload
          continue;
        }
      }
      // Job / education block fields: a slot beyond what the profile has (3rd job) is left alone;
      // a slot for an entry we know but lack this detail for goes to "Needs you", never to AI.
      if (/^(exp\.|edu\.auto\.)/.test(w.key || '') && !res) {
        var fam = /^exp\./.test(w.key) ? M.experienceEntries(P).length : M.filledLevels(P).length;
        if ((w.d.groupIndex || 0) >= fam || !w.d.required) continue;
        w.noAI = true;
      }
      leftovers.push(w);
    }

    // 3. saved answers (exact / near-exact question match)
    var stillOpen = [];
    for (var j = 0; j < leftovers.length; j++) {
      var lw = leftovers[j];
      var ans = lw.d.label ? M.matchAnswer(lw.d.label, data.answers) : null;
      if (ans) {
        var snap2 = D.snapshot(lw.ref);
        var r2 = await apply(lw.ref, lw.d, [ans.a]);
        if (r2.ok) {
          items.push({ uid: lw.d.uid, label: labelFor(lw.d), value: display(r2.shown), source: 'saved', canUndo: true, canSave: false, snap: snap2 });
          D.highlight(lw.ref, 'saved'); stats.saved++;
          continue;
        }
      }
      stillOpen.push(lw);
    }

    // 4. AI — only for real questions the rules could not answer
    var cfg = RF.providers.resolve(settings.ai);
    var aiCandidates = stillOpen.filter(function (w) {
      if (opts.verify && state.asked[w.d.uid]) return false;
      return !w.noAI && w.d.label && w.d.label.length >= 3 && !w.d.datePart && M.looksLikeQuestion(w.d) && !(w.d.kind === 'checkbox' && /agree|accept|consent|terms|privacy|confirm|declare|certify|acknowledge/i.test(w.d.label));
    });
    var aiAnswered = {};
    if (settings.fill.useAI && RF.providers.isReady(cfg) && aiCandidates.length) {
      RF.ui.toast('Asking ' + cfg.short + ' about ' + aiCandidates.length + ' question' + (aiCandidates.length > 1 ? 's' : '') + '…', 'info', 8000);
      try {
        aiCandidates.slice(0, 30).forEach(function (w) { state.asked[w.d.uid] = true; });
        var questions = aiCandidates.slice(0, 30).map(function (w) {
          var q = { id: w.d.uid, question: w.d.label, type: aiTypeOf(w.d) };
          if (w.d.options && w.d.options.length) q.options = w.d.options.filter(function (o) { return o.text && !/^(select|choose|--|please)/i.test(o.text); }).slice(0, 40).map(function (o) { return o.text; });
          if (w.d.maxLength) q.maxLength = w.d.maxLength;
          if (w.d.section) q.section = w.d.section;
          return q;
        });
        var resp = await sendBg({ type: 'RF_AI_ANSWER', questions: questions, page: { title: document.title.slice(0, 120), host: location.hostname, company: guessCompany(), role: guessRole(), jd: jobDescription() } });
        aiAnswered = resp.answers || {};
      } catch (e) {
        stats.aiError = e.message || String(e);
      }
    }
    for (var k = 0; k < stillOpen.length; k++) {
      var ow = stillOpen[k];
      var a = aiAnswered[ow.d.uid];
      if (filled(a)) {
        var snap3 = D.snapshot(ow.ref);
        var r3 = await apply(ow.ref, ow.d, Array.isArray(a) ? a.map(String) : [String(a)]);
        if (r3.ok) {
          items.push({ uid: ow.d.uid, label: labelFor(ow.d), value: display(r3.shown), source: 'ai', canUndo: true, canSave: true, snap: snap3 });
          D.highlight(ow.ref, 'ai'); stats.ai++;
          continue;
        }
      }
      // 5. Ask the user — only for fields that matter (labelled, or required)
      if ((ow.d.label && ow.d.label.length >= 2) || ow.d.required) {
        if (ow.d.kind === 'checkbox' && !ow.d.required) continue;
        items.push({ uid: ow.d.uid, label: labelFor(ow.d) || ow.d.placeholder || ow.d.name, source: 'manual', canSave: !ow.noAI && ow.d.groupIndex === undefined && !ow.d.datePart && (M.looksLikeQuestion(ow.d) || ow.d.kind !== 'text'), hint: ow.d.required ? 'Required — fill this in on the page' : 'Fill this in on the page' });
        D.highlight(ow.ref, 'manual');
        stats.needs++;
      }
    }

    state.items = keep.concat(items).sort(function (x, y) { return uidNum(x.uid) - uidNum(y.uid); });
    state.refs = Object.assign({}, state.refs, scanned.els);
    stats.filled = stats.profile + stats.saved + stats.ai + stats.resume;

    // 6. More jobs / degrees in the profile than blocks on the form → click "Add" and go again.
    // Also when the section has no block yet (Workday shows only an "Add" button at first).
    if (settings.fill.addEntries !== false && depth < 14) {
      // A click that produced no recognisable block is not repeated on this page (no runaway adding).
      var tried = state.addFailed || (state.addFailed = {});
      var more = null;
      var expN = M.experienceEntries(P).length, eduN = M.filledLevels(P).length;
      var levelEdu = all.some(function (w) { return /^edu\.(ssc|hsc|diploma|ug|pg)\./.test(w.key || ''); });
      if (!tried.exp && expN > groups.exp) more = 'exp';
      else if (!tried.edu && eduN > groups.edu && (groups.edu >= 1 || !levelEdu)) more = 'edu';
      if (more) {
        var famRe = more === 'exp' ? /^exp\./ : /^edu\.auto\./;
        var famFields = all.filter(function (w) { return w.key && famRe.test(w.key); });
        var lastOfFam = famFields.slice().sort(byPage).pop();
        var anchor = lastOfFam && (lastOfFam.ref.el || (lastOfFam.ref.members && lastOfFam.ref.members[0]));
        var btn = findAddButton(more, anchor);
        if (btn) {
          btn.click();
          // wait for the new block to render; if nothing appears, don't click again
          var grew = await waitForFamily(famRe, famFields.length, 5000);
          if (!grew) tried[more] = true;
          var next = await fillInner({ top: opts.top, auto: true }, depth + 1);
          ['filled', 'profile', 'saved', 'ai', 'resume', 'needs', 'skippedExisting'].forEach(function (s) { stats[s] += next[s] || 0; });
          stats.fields = Math.max(stats.fields, next.fields || 0);
          if (next.aiError) stats.aiError = next.aiError;
          if (depth === 0) afterTopFill(opts, stats, settings);
          return stats;
        }
      }
    }

    if (settings.fill.showPanel !== false && (state.items.length || stats.fields)) showPanel(stats);
    if (!opts.verify && (!opts.auto || stats.filled)) {
      var msg = 'Filled ' + stats.filled + ' field' + (stats.filled === 1 ? '' : 's') + (stats.needs ? ', ' + stats.needs + ' need you' : '') + (stats.skippedExisting ? '. Kept ' + stats.skippedExisting + ' you had already filled' : '');
      RF.ui.toast(stats.aiError ? msg + '. AI: ' + stats.aiError : msg, stats.aiError ? 'warn' : 'success', stats.aiError ? 9000 : 3500);
    }

    if (depth === 0) afterTopFill(opts, stats, settings);
    return stats;
  }

  function familyCount(re) {
    var s = D.scan();
    return s.descs.filter(function (d) { if (M.isSensitive(d) || d.kind === 'file') return false; var c = M.classify(d); return c && re.test(c.key); }).length;
  }
  async function waitForFamily(re, before, ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < ms) {
      await D.sleep(250);
      if (familyCount(re) > before) { await D.waitQuiet(600, 3000); return true; } // let the rest of the block build
    }
    return false;
  }

  function afterTopFill(opts, stats, settings) {
    armAutoFill(settings);
    // Fields that rendered while we were busy produce no new DOM changes later; look once more.
    setTimeout(checkForNewFields, 1500);
    if (opts.top !== false && stats.filled && !state.tracked && settings.fill.trackApplications !== false) {
      state.tracked = true;
      sendBg({ type: 'RF_TRACK', app: { url: location.origin + location.pathname, company: guessCompany(), role: guessRole(), filled: stats.filled } }).catch(function () {});
    }
  }

  // Repeated blocks get their heading, so five "Country" rows say which job they belong to.
  function labelFor(d) {
    var l = d.datePart ? d.label + ' (' + d.datePart + ')' : d.label;
    if (d.groupIndex !== undefined && d.section && l && d.section.toLowerCase().indexOf(String(l).toLowerCase()) === -1) l += ', ' + d.section;
    return l;
  }

  // ---------- auto-fill the next step of multi-step forms ----------
  // Only on a page where the user already pressed Autofill, and only while the panel is open.
  function armAutoFill(settings) {
    if (settings.fill.autoNext === false || state.observer) return;
    state.armedUntil = Date.now() + 30 * 60 * 1000;
    var timer = null;
    state.observer = new MutationObserver(function (muts) {
      if (state.running || Date.now() > state.armedUntil) return;
      if (muts.every(function (m) { return m.target && m.target.closest && m.target.closest('#' + D.HOST_ID); })) return;
      clearTimeout(timer);
      timer = setTimeout(checkForNewFields, 900);
    });
    state.observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'hidden', 'aria-hidden', 'disabled', 'readonly', 'aria-disabled'] });
  }
  function disarm() {
    if (state.observer) state.observer.disconnect();
    state.observer = null;
  }
  function checkForNewFields() {
    if (state.running || !state.observer) return;
    var s = D.scan();
    var fresh = s.descs.filter(function (d) { return !state.seen[d.uid] && d.kind !== 'file' && !M.isSensitive(d) && !filled(D.currentValue(s.els[d.uid])) && M.classify(d); });
    s.descs.forEach(function (d) { state.seen[d.uid] = true; });
    if (fresh.length) fill({ auto: true });
  }

  // ---------- panel ----------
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
    s.auto = !!state.observer;
    RF.ui.showPanel({ items: state.items, stats: s, handlers: handlers });
  }

  async function saveAnswer(item) {
    var ref = state.refs[item.uid];
    var val = RF.dom.currentValue(ref);
    if (!filled(val) || !item.label) return false;
    var data = await RF.profile.loadAll();
    var answers = data.answers.filter(function (a) { return RF.matcher.norm(a.q) !== RF.matcher.norm(item.label); });
    answers.unshift({ q: item.label, a: String(val).slice(0, 4000), t: Date.now(), host: location.hostname });
    await RF.profile.saveAnswers(answers.slice(0, 500));
    return true;
  }

  // Field structure only — labels, types, options. Never the values.
  async function reportForm() {
    var s = RF.dom.scan();
    var fields = s.descs.map(function (d) {
      var item = state.items.filter(function (i) { return i.uid === d.uid; })[0];
      var c = RF.matcher.isSensitive(d) ? null : RF.matcher.classify(d);
      return {
        label: d.label, kind: d.kind, type: d.inputType, name: d.name, id: d.id, attrs: d.attrs, autocomplete: d.autocomplete,
        section: d.section, legend: d.legend, datePart: d.datePart || undefined, required: d.required,
        options: d.options ? d.options.slice(0, 25).map(function (o) { return o.text; }) : undefined,
        classifiedAs: c ? c.key : null, result: item ? item.source : 'not handled'
      };
    });
    var report = { host: location.hostname, path: location.pathname, title: document.title.slice(0, 140), at: new Date().toISOString(), version: RF.api.runtime.getManifest().version, fields: fields };
    await sendBg({ type: 'RF_SAVE_REPORT', report: report });
    return fields.length;
  }

  var handlers = {
    close: function () {
      RF.ui.closePanel();
      RF.dom.unhighlightAll();
      disarm();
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
      disarm();
      showPanel();
      RF.ui.toast('Undid every change ResumeFlow made on this page.', 'info');
    },
    save: function (item) { return saveAnswer(item).then(function (ok) { if (!ok) RF.ui.toast('Type an answer on the page first, then save it.', 'warn'); return ok; }); },
    saveAll: async function () {
      var n = 0;
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if ((it.source === 'manual' || it.source === 'ai') && it.canSave !== false) { if (await saveAnswer(it)) n++; }
      }
      RF.ui.toast(n ? 'Saved ' + n + ' answer' + (n > 1 ? 's' : '') + '. Similar questions on other sites will use them.' : 'No typed answers to save yet. Answer the highlighted questions first.', n ? 'success' : 'info');
      return n;
    },
    report: function () {
      return reportForm().then(function (n) {
        RF.ui.toast('Saved a report of this form (' + n + ' fields, no personal values). Export it from Settings → Diagnostics.', 'success', 6000);
      }, function (e) { RF.ui.toast('Could not save report: ' + e.message, 'error'); });
    },
    fillAgain: function () { fill({}).then(function (s) { if (s && s.fields === 0) { showPanel(); RF.ui.toast('No new fields found on this step.', 'info'); } }); }
  };

  function clear() {
    RF.ui.closePanel();
    RF.dom.unhighlightAll();
    disarm();
    state.items = []; state.refs = {}; state.seen = {}; state.addFailed = {}; state.asked = {};
    return { cleared: true };
  }

  RF.run = async function (cmd) {
    cmd = cmd || {};
    M = RF.matcher; D = RF.dom;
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
