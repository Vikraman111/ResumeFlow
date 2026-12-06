// ResumeFlow fill pipeline (runs in every frame it is injected into).
// Order: profile rules -> saved answers -> AI (only for leftover questions) -> ask the user.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};
  var M, D;

  var state = RF.state = RF.state || { running: false, items: [], refs: {}, seen: {}, asked: {}, comboTries: {}, data: null, observer: null, armedUntil: 0, tracked: false };
  state.asked = state.asked || {};
  state.userSigs = state.userSigs || {}; // fields the user typed in or changed: never filled again on this page
  state.sigOf = state.sigOf || {};       // uid -> stable field name (see dom.scan)

  // ---------- activity log ----------
  // Every step that changes the page, in the console ("[ResumeFlow] ...") and in the panel, so a run
  // on a real site can be read back afterwards instead of guessed from screenshots.
  function log(msg) {
    var line = new Date().toTimeString().slice(0, 8) + '  ' + msg;
    state.activity = state.activity || [];
    state.activity.push(line);
    if (state.activity.length > 400) state.activity.shift();
    try { console.info('[ResumeFlow] ' + msg); } catch (e) { /* console unavailable */ }
  }
  function short(t) { return '“' + String(t || '').replace(/\s+/g, ' ').trim().slice(0, 60) + '”'; }
  // what the site says is wrong inside a form (its own error texts)
  function formErrors(form) {
    return Array.prototype.filter.call((form.__rfBox || form).querySelectorAll('[role="alert"], [aria-live="assertive"], [class*="error"], [class*="invalid-feedback"], [class*="message-summary"], [class*="message-detail"]'), function (n) {
      // a message, not a field or its label
      return D.isShown(n) && D.clean(n.textContent) && !n.querySelector('input, select, textarea, label') && n.tagName !== 'LABEL' && !/label/i.test(String(n.className || ''));
    })
      .map(function (n) { return D.clean(n.textContent).slice(0, 80); }).filter(function (t, i, a) { return a.indexOf(t) === i; }).slice(0, 4);
  }

  // ---------- the user's own edits win ----------
  // Real keystrokes and clicks are isTrusted; our own filling dispatches synthetic events, so this
  // only ever sees the user. Remember the field both on the element and by its stable name, because
  // Workday and React sites swap the element for a fresh one when it is edited.
  function isOurUI(el) {
    if (el.closest('#' + RF.dom.HOST_ID)) return true;
    for (var r = el.getRootNode && el.getRootNode(); r && r.host; r = r.host.getRootNode()) if (r.host.id === RF.dom.HOST_ID) return true;
    return false;
  }
  function sigFromRefs(el, refs) {
    if (el.__rfUid && state.sigOf[el.__rfUid]) return state.sigOf[el.__rfUid];
    for (var k in refs) {
      var r = refs[k];
      if (r && ((r.members && r.members.indexOf(el) !== -1) || r.box === el || (r.box && r.box.contains(el)))) return state.sigOf[k];
    }
    return '';
  }
  function markUser(el) {
    if (!el || !el.closest || isOurUI(el)) return;
    el.__rfUser = true;
    var sig = sigFromRefs(el, state.refs);
    if (!sig && !el.__rfSigTried) {
      // A field the site re-drew since our last look: name it now, before the next re-draw loses the flag.
      el.__rfSigTried = true;
      var s = RF.dom.scan();
      s.descs.forEach(function (d) { state.sigOf[d.uid] = d.sig; });
      sig = sigFromRefs(el, s.els);
    }
    if (sig) state.userSigs[sig] = true;
  }
  var FIELD_SEL = 'input, select, textarea, [contenteditable=""], [contenteditable="true"], [role="combobox"], button[aria-haspopup="listbox"]';
  var BOX_SEL = '[data-automation-id="multiSelectContainer"], [data-uxi-widget-type="multiselect"], [data-automation-id^="formField-"]';
  function targetOf(e) { var p = e.composedPath ? e.composedPath() : []; return p[0] && p[0].nodeType === 1 ? p[0] : e.target; }
  function watchUser() {
    if (state.userWatch) return;
    state.userWatch = true;
    // when the user last scrolled, typed or clicked: page changes right after that are theirs, and an
    // automatic refill then would scroll the page away from what they are doing
    var busy = function (e) { if (e.isTrusted && !RF._acting && !(e.target && e.target.closest && isOurUI(e.target))) state.lastUserAt = Date.now(); };
    ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach(function (t) { document.addEventListener(t, busy, { capture: true, passive: true }); });
    var onEdit = function (e) {
      if (!e.isTrusted || RF._acting) return; // RF._acting: our own el.click() on a checkbox/radio
      var t = targetOf(e);
      markUser(t && t.closest ? t.closest(FIELD_SEL) || t : t);
    };
    document.addEventListener('input', onEdit, true);
    document.addEventListener('change', onEdit, true);
    // Dropdowns drawn by the site: remember which field the user opened, then credit the pick to it.
    document.addEventListener('pointerdown', function (e) {
      if (!e.isTrusted || RF._acting) return;
      var t = targetOf(e);
      if (!t || !t.closest || isOurUI(t)) return;
      var opt = t.closest('[role="option"], [data-automation-id="promptOption"], .select2-results__option, .chosen-results li');
      if (opt) { if (state.lastField) markUser(state.lastField); return; }
      // removing a picked value: the × on a pill
      var del = t.closest('[data-automation-id="DELETE_charm"], [data-automation-id*="delete" i], [aria-label*="remove" i], [aria-label*="delete" i], [aria-label*="clear" i]');
      var box = t.closest(BOX_SEL);
      if (del && box) { markUser(box.querySelector('input') || del); return; }
      var f = t.closest(FIELD_SEL + ', .select2-container, .chosen-container, .bootstrap-select');
      if (!f && box) f = box.querySelector('input, [role="combobox"], button[aria-haspopup="listbox"]');
      if (f) {
        // a drawn widget stands in for a hidden select: credit the select
        var proxy = !f.matches(FIELD_SEL) || f.closest('.select2-container, .chosen-container, .bootstrap-select');
        if (proxy) { var hid = (f.closest('.select2-container, .chosen-container, .bootstrap-select') || f).previousElementSibling; if (hid && hid.tagName === 'SELECT') f = hid; }
        state.lastField = f;
      }
    }, true);
  }
  // A phone code the site pre-selected (+1 from its own country) is a default, not an answer: switch it
  // to India unless the user picked it (byUser runs first).
  function siteDefaultCode(w) {
    return w.key === 'countryCode' && !/\bindia\b|(^|\D)91\b|^\s*IND?\s*$/i.test(D.currentValue(w.ref));
  }
  // Site-filled values the profile may replace: plain facts (name, email, phone, address, education,
  // jobs...), not long answers, dates (same day in another format), multi-pick lists or checkboxes.
  function replaceable(w) {
    // email: the one already there is usually the account the user signed in with; changing it can force re-verification
    if (!w.key || w.key === 'resume' || /^(career\.summary|skills\.|contact\.email)/.test(w.key)) return false;
    // a Month or Year box on its own compares cleanly ("12" vs "10"); whole dates in other formats do not
    if (w.d.readonlyDate || (w.d.prompt && w.d.multi)) return false;
    return ['text', 'select', 'combobox', 'radio'].indexOf(w.ref.kind) !== -1 && !/date/i.test(w.d.inputType || '');
  }
  function words(s) { return M.norm(s).split(' ').filter(Boolean); }
  // Does what the site put there already say the same as the profile? Case, punctuation, a "+91",
  // "Ltd" or ", TAMIL NADU" extra do not count as different.
  function sameAsProfile(cur, res, w) {
    if (!filled(cur)) return false;
    // the site's "Other" for a school its list lacks (the name went into the "Other …" box)
    if (/^edu\..*\.(school|university)$/.test(w.key || '') && /^others?$/i.test(String(cur).trim()) && w.ref.kind !== 'text') return true;
    var values = res.values;
    if (w.ref.kind !== 'text' || w.d.prompt || (w.d.options && w.d.options.length)) {
      if (M.matchOption([{ value: '', text: String(cur) }], values, res.numeric) !== -1) return true;
    }
    var cw = words(cur), cd = String(cur).replace(/\D/g, '');
    return values.some(function (v) {
      var vw = words(v), vd = String(v).replace(/\D/g, '');
      if (!vw.length) return false;
      if (vd.length >= 6 && cd.length >= vd.length && cd.slice(-vd.length) === vd) return true; // +91 98765 43210
      if (vw.join(' ') === cw.join(' ')) return true;
      var short = vw.length <= cw.length ? vw : cw, long = short === vw ? cw : vw;
      return short.join('').length >= 3 && short.every(function (t) { return long.indexOf(t) !== -1; }); // "Infosys" ~ "Infosys Ltd"
    });
  }
  function byUser(w) {
    if (w.d.sig && state.userSigs[w.d.sig]) return true;
    var r = w.ref || {};
    return !!((r.el && r.el.__rfUser) || (r.members && r.members.some(function (m) { return m.__rfUser; })));
  }

  // Fill dependent fields first (country before state, state before city...)
  var ORDER = ['countryCode', 'address.current.country', 'address.permanent.country', 'address.current.state', 'address.permanent.state', 'address.current.district', 'address.permanent.district', 'address.current.city', 'address.permanent.city'];
  function orderOf(key) { var i = ORDER.indexOf(key); return i === -1 ? ORDER.length : i; }
  function uidNum(uid) { return parseInt(String(uid).slice(1), 10) || 0; }
  function display(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').slice(0, 120); }
  function filled(v) { return v !== undefined && v !== null && String(v).trim() !== ''; }

  // A search-box dropdown the profile could not fill (nothing in its list fits) is tried at most twice per
  // press of Fill. Each try scrolls to it, opens it and types; the automatic passes after every Add and on
  // page changes kept doing that every few seconds, pulling the page away from the user.
  async function applyLimited(w, ref, d, values, numeric) {
    var el = ref && (ref.el || (ref.members && ref.members[0]));
    if (!ref || !(ref.kind === 'combobox' || serverList(ref, d))) return apply(ref, d, values, numeric);
    var bySig = !/^(exp|edu)\./.test(w.key || '') && w.d.sig; // entry forms open fresh boxes with the same name
    var k = (w.key || '') + '|' + values.slice(0, 3).join('|') + '#' + (state.fillGen || 0);
    var prev = (el && el.__rfTries && el.__rfTries.k === k && el.__rfTries) || (bySig && state.comboTries && state.comboTries[bySig] && state.comboTries[bySig].k === k && state.comboTries[bySig]) || null;
    var n = prev ? prev.n : 0;
    if (n >= 2) return { ok: false, skipped: true };
    var r = await apply(ref, d, values, numeric);
    if (!r.ok) { var t = { k: k, n: n + 1 }; if (el) el.__rfTries = t; if (bySig) (state.comboTries = state.comboTries || {})[bySig] = t; }
    return r;
  }

  // A hidden <select> drawn as a search box (select2) whose choices come from the server as you type:
  // it holds only "Select an option" until searched (Avature's Institution, Type of Degree).
  function serverList(ref, d) {
    return !!(ref && ref.kind === 'select' && ref.box && Array.prototype.filter.call(ref.el.options, function (o) { return o.value; }).length === 0);
  }

  // A school the site's list lacks: its own instructions usually say to pick "Other" and type the name
  // into the box that then appears. `opener` is the search box (or the box drawn for a hidden select).
  async function otherSchool(ref, opener, d, values, scope) {
    if (!/school|college|universit|institut/i.test(d.label || '') || !/^edu\./.test(d.__key || '') || !values[0]) return null;
    var before = Array.prototype.slice.call((ref.el.closest(scope) || document).querySelectorAll('input, textarea')).filter(function (i) { return D.isShown(i); });
    var oth = await D.fillCombobox(opener, ['Other', 'Others', 'Not Listed', 'Not in list']);
    if (!oth) return null;
    log('Picked ' + short(D.currentValue(ref)) + ' for ' + short(d.label) + ': ' + short(values[0]) + ' is not in the site\'s list');
    var box = ref.el.closest(scope) || document;
    var other = null;
    for (var ow = 0; ow < 16 && !other; ow++) { // the site adds the name box a moment later
      await D.sleep(250);
      other = Array.prototype.filter.call(box.querySelectorAll('input[type="text"], input:not([type]), textarea'), function (i) {
        if (i === ref.el || !D.isShown(i) || i.value || before.indexOf(i) !== -1) return false;
        return true;
      })[0] || null;
    }
    if (other) { D.typeInto(other, String(values[0])); log('Typed ' + short(values[0]) + ' into ' + short((other.id && (document.querySelector('label[for="' + other.id + '"]') || {}).textContent) || other.name)); }
    return { ok: true, shown: 'Other: ' + values[0] };
  }

  // Apply a value to a field. Returns { ok, shown }.
  async function apply(ref, d, values, numeric) {
    var kind = ref.kind;
    if (d.datePart) {
      values = M.datePartValues(values[0], d.datePart);
      numeric = null;
      if (!values.length) return { ok: false };
      // a search box filters by what it shows ("October"); typing "10" finds nothing there
      if (d.datePart === 'month' && (kind === 'combobox' || d.prompt)) values = values.filter(function (v) { return isNaN(v); }).concat(values.filter(function (v) { return !isNaN(v); }));
    }
    // the field's own id / name says it is a Month or Year box (not its label: "Joining date (month/year)" takes a whole date)
    var partBox = !d.datePart && /(^|[^a-z])(month|year)([^a-z]|$)|(month|year)$|(month|year)[-_]?input/i.test([d.id, d.name].join(' '));
    if (partBox && values[0] && /\d{1,4}[\/.-]\d{1,2}([\/.-]\d{1,4})?/.test(String(values[0]))) return { ok: false }; // a whole date into a Month or Year box
    if (kind === 'text' && d.prompt) { // Workday-style "type, press Enter, pick" box
      // a multi-pick box is used for lists (skills); other fields in one (Field of Study) take one answer
      var multi = d.multi && (!d.__key || /^skills\./.test(d.__key));
      var list = values.length === 1 && multi ? String(values[0]).split(/\s*[,;]\s*/) : values;
      // values this box already said are not in its list: not searched again on this page
      var missKey = d.sig || d.uid, missed = (state.promptMiss = state.promptMiss || {})[missKey] || [];
      if (multi) { // already there (a pill shows it): do not add twice
        var have = M.norm(D.currentValue(ref));
        list = list.filter(function (x) { var n = M.norm(x); return n && have.indexOf(n) === -1 && missed.indexOf(x) === -1; });
        if (!list.length) return { ok: true, shown: D.currentValue(ref) };
      } else if (list.length && list.length < 4) {
        // not in the site's list as written: shorter forms ("Computer Science and Business Systems" -> "Computer Science")
        var first = String(list[0]), more = first.replace(/\s*\([^)]*\)/g, '').split(/\s+(?:and|&)\s+|\s*[,/]\s*/).filter(function (x) { return x.length >= 3 && x !== first; });
        var w2 = first.split(/\s+/); if (w2.length > 2) more.push(w2.slice(0, 2).join(' '));
        more.forEach(function (x) { if (list.indexOf(x) === -1) list.push(x); });
      }
      var got = await D.fillPrompt(ref.el, list.filter(filled), multi);
      var miss = list.filter(filled).filter(function (x) { return got.indexOf(x) === -1; });
      state.promptMiss[missKey] = missed.concat(miss);
      if (multi && !got.length && D.currentValue(ref)) { log(short(d.label) + ': nothing more the site accepts (not in its list: ' + miss.slice(0, 8).join(', ') + ')'); return { ok: true, shown: D.currentValue(ref) }; }
      log(short(d.label) + ': the site accepted ' + (got.length ? got.join(', ') : 'none') + (miss.length ? '; not in its list: ' + miss.slice(0, 8).join(', ') : ''));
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
      if (idx === -1 && serverList(ref, d)) { // still empty: search in its own box, like a person would
        await D.fillCombobox(ref.box, values, numeric);
        await D.sleep(200);
        var si = ref.el.selectedIndex, so = si >= 0 && ref.el.options[si];
        if (so && so.value) return { ok: true, shown: D.clean(so.text) };
        var os = await otherSchool(ref, ref.box, d, values, 'fieldset, form');
        if (os) return os;
        return { ok: false };
      }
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
      if (!okc) { var oc = await otherSchool(ref, ref.el, d, values, '.profile-item-content, form, [class*="form"]'); if (oc) return oc; }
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
      // "Other Institution" after "Institution" (shown once Other is picked) is the same entry, not the next one
      var otherBox = seen[fam][k] && /^(other|if other|please specify)\b/i.test(w.d.label || '');
      if (idx[fam] === -1 || (seen[fam][k] && !otherBox)) { idx[fam]++; seen[fam] = {}; }
      seen[fam][k] = 1;
      w.d.groupIndex = idx[fam];
      groups[fam] = idx[fam] + 1;
    });
    return groups;
  }

  // ---------- entry lists (jobs / degrees / licences saved as cards) ----------
  // Many ATSs (Oracle Recruiting Cloud, SuccessFactors, Lever-style profiles...) show each saved entry
  // as a card with Edit and Delete/Remove, an "Add ..." button under the list, and a small form with
  // Save / Cancel when adding or editing. A résumé import leaves half-empty cards behind ("Unnamed
  // License", "Untitled position", "Fields to fix"). Found by what the page shows, not by one site's markup.
  var LIST_HEADS = 'h1, h2, h3, h4, h5, h6, [role="heading"], legend, [class*="title"], [class*="heading"]';
  var LIC_ADD_RE = /^\+?\s*add\b.*\b(licen[cs]es?|certificat\w*)\b/i;
  function famOfHeading(t) { return /experience|employment|work history|career history|positions?$|where have you worked/i.test(t) ? 'exp' : /education|academic|qualifications?$|where (have|did) you stud|schools? attended|colleges? attended/i.test(t) ? 'edu' : /licen[cs]es?|certificat/i.test(t) ? 'lic' : null; }
  function isOpen(f) { return f.isConnected && D.isShown(f); }
  function btnName(b) { return D.clean(b.getAttribute('aria-label') || b.getAttribute('title') || b.innerText || b.textContent || ''); }
  function buttonsIn(root, includeHidden) {
    return Array.prototype.filter.call(root.querySelectorAll('button, [role="button"], a[href="#"], a:not([href])'), function (b) { return !b.closest('#' + D.HOST_ID) && (includeHidden || D.isShown(b)); });
  }
  var EDIT_RE = /^(edit|modify|change)\b/i, DEL_RE = /^(delete|remove|trash|discard)\b|^[×✕✖]$/i, SAVE_RE = /^(save|done|update|save changes|save (and|&) close|ok|add|add (work )?(experience|employment|job|position|education|qualification|degree|school|licen[cs]e|certificate|certification|entry))$/i, CANCEL_RE = /^(cancel|discard changes|close)$/i;
  function isEditBtn(b) { return EDIT_RE.test(btnName(b)) || (/\bedit\b/i.test(String(b.className || '')) && !btnName(b)); }
  function isDelBtn(b) { return DEL_RE.test(btnName(b)) || (/\b(delete|remove|trash)\b/i.test(String(b.className || '')) && !btnName(b)); }
  // hidden ones count: sites hide the section's Add button while one of its forms is open
  function addBtnFor(root, fam) {
    return buttonsIn(root, true).filter(function (b) {
      var t = btnName(b);
      return fam === 'lic' ? LIC_ADD_RE.test(t) : ADD_RE[fam].test(t) || /^\+?\s*add\s*\+?$/i.test(t);
    })[0] || null;
  }
  var FIELD_Q = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea';
  function hasFields(el) { return Array.prototype.some.call(el.querySelectorAll(FIELD_Q), function (i) { return D.isShown(i); }); }
  // The section for each family: the nearest box around its heading that also holds its Add button.
  function famBlocks() {
    var out = {};
    document.querySelectorAll(LIST_HEADS).forEach(function (h) {
      if (h.closest('#' + D.HOST_ID)) return;
      var t = D.clean(h.textContent);
      if (!t || t.length > 50) return;
      var fam = famOfHeading(t);
      if (!fam || out[fam]) return;
      for (var b = h.parentElement, i = 0; b && b !== document.body && i < 7; b = b.parentElement, i++) {
        if (addBtnFor(b, fam)) {
          // too far up if it holds another family's heading as well
          var other = Array.prototype.some.call(b.querySelectorAll(LIST_HEADS), function (x) { var f = famOfHeading(D.clean(x.textContent)); return f && f !== fam && D.clean(x.textContent).length <= 50; });
          if (!other) out[fam] = b;
          return;
        }
      }
    });
    return out;
  }
  // The text a card shows, without its buttons' labels
  // Word by word from the text nodes, skipping buttons: a hidden card has no innerText, and its
  // textContent glues lines together ("Software Developer InternAcme").
  function cardLines(t) {
    var parts = [], walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT);
    for (var n = walker.nextNode(); n; n = walker.nextNode()) {
      var pe = n.parentElement;
      if (pe && pe.closest('button, [role="button"], script, style')) continue;
      var v = D.clean(n.nodeValue);
      if (v) parts.push(v);
    }
    return parts;
  }
  function cardText(t) { return cardLines(t).join(' '); }
  var FLAG_RE = /fields? to fix|incomplete|missing (info|information|details|fields?)|needs? (attention|review|more info)|required fields?/i;
  function tileBlocks() {
    var out = {}, blocks = famBlocks();
    Object.keys(blocks).forEach(function (fam) {
      var b = blocks[fam], tiles = [], forms = [];
      var btns = buttonsIn(b, true); // the card list may be hidden while an Add form is open
      // cards: the smallest box around an Edit button that also has a Delete, and no fields of its own
      btns.filter(isEditBtn).forEach(function (e) {
        for (var t = e.parentElement; t && t !== b; t = t.parentElement) {
          var inner = buttonsIn(t, true);
          if (inner.filter(isEditBtn).length > 1) return; // reached the list itself
          var del = inner.filter(isDelBtn)[0];
          var text = del ? cardText(t) : '';
          if (del && text.length >= 2) { // the button group alone has no text: keep going up to the card
            if (hasFields(t) || tiles.some(function (x) { return x.el === t; })) return;
            tiles.push({ el: t, text: text, lines: cardLines(t), label: text.replace(/fields? to fix:?\s*\d*/i, '').replace(FLAG_RE, '').replace(/\s*[:·-]\s*$/, '').trim(), flagged: FLAG_RE.test(text) || !!t.querySelector('[aria-invalid="true"], [class*="error"], [class*="invalid"]'), unnamed: /^(unnamed|untitled|no (title|name)|new (job|position|entry|education|license|licence|certificate))\b/i.test(text), edit: e, del: del });
            return;
          }
        }
      });
      // Open entry forms: the box around a Save button's fields. On some sites (Oracle) the form opens
      // inside the same box as the cards, so the form is the tightest box around the fields themselves,
      // and its Save / Cancel are looked up in the surrounding box.
      btns.filter(function (x) { return D.isShown(x) && SAVE_RE.test(btnName(x)); }).forEach(function (sv) {
        for (var bx = sv.parentElement, up = 0; bx && bx !== b && up < 6; bx = bx.parentElement, up++) {
          if (!hasFields(bx)) continue;
          // an entry form has its own Cancel next to its Save. A section's "Add" / "Add Another" with no
          // Cancel (Workday's skills, websites, jobs) is not a form: leave that page to the normal flow.
          if (!buttonsIn(bx).some(function (c) { return CANCEL_RE.test(btnName(c)); })) return;
          var fields = Array.prototype.filter.call(bx.querySelectorAll(FIELD_Q + ', input[type="checkbox"], input[type="radio"]'), function (i) { return D.isShown(i) || D.isShown(i.parentElement); });
          var f = fields.length ? fields[0].parentElement : null;
          while (f && f !== bx && !fields.every(function (i) { return f.contains(i); })) f = f.parentElement;
          if (!f) return;
          if (f === bx && tiles.some(function (t) { return bx.contains(t.el); })) {
            // the fields' box is also the cards' box: narrow to the part holding the fields but no card
            var kids = Array.prototype.filter.call(bx.children, function (c) { return fields.some(function (i) { return c.contains(i); }); });
            if (kids.length !== 1) return;
            f = kids[0];
          }
          if (tiles.some(function (t) { return f.contains(t.el); })) return; // that is the section's own Add button
          if (forms.indexOf(f) === -1) {
            f.__rfBox = bx; forms.push(f);
            fields.forEach(function (i) { if (!('__rfStart' in i)) i.__rfStart = i.type === 'checkbox' || i.type === 'radio' ? null : (i.value || ''); });
          }
          return;
        }
      });
      if (tiles.length || forms.length) out[fam] = { block: b, tiles: tiles, forms: forms };
    });
    return out;
  }
  // a page laid out this way (cards, or an entry form with its own Save), also before the first card exists
  function hasTileUI() { return Object.keys(tileBlocks()).length > 0; }
  function tileCount() { var tb = tileBlocks(); return Object.keys(tb).reduce(function (n, f) { return n + tb[f].tiles.length; }, 0); }
  // "MM/YYYY" from whatever the profile holds: 2026-04, 2026-04-01, 04/2026, Apr 2026, April 2026
  var MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function monthYear(v) {
    v = String(v || '').trim();
    var m = /^(\d{4})-(\d{1,2})/.exec(v);
    if (m) return ('0' + m[2]).slice(-2) + '/' + m[1];
    m = /^(\d{1,2})[\/.-](\d{4})$/.exec(v);
    if (m) return ('0' + m[1]).slice(-2) + '/' + m[2];
    m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(v); // dd/mm/yyyy
    if (m) return ('0' + m[2]).slice(-2) + '/' + m[3];
    m = /([a-z]{3})[a-z]*\.?\s*,?\s*(\d{4})/i.exec(v);
    if (m && MONTHS.indexOf(m[1].toLowerCase()) !== -1) return ('0' + (MONTHS.indexOf(m[1].toLowerCase()) + 1)).slice(-2) + '/' + m[2];
    return '';
  }
  function famEntries(fam, P) {
    if (fam === 'exp') return M.experienceEntries(P).map(function (e) { return { strong: [e.company], weak: [e.title], date: monthYear(e.start), current: !!e.current }; });
    if (fam === 'edu') return M.filledLevels(P).map(function (l) { var e = (P.edu || {})[l] || {}; return { strong: [e.school, e.university], weak: [e.branch], date: '', level: l }; });
    if (fam === 'lic') return (((P.skills || {}).certifications) || []).map(function (c) { return { strong: [typeof c === 'string' ? c : (c && (c.name || c.title)) || ''], weak: [], date: '' }; });
    return [];
  }
  var FILLER = { of: 1, and: 1, the: 1, in: 1, at: 1, for: 1 };
  function namedIn(name, tw) {
    var nw = words(name).filter(function (x) { return !FILLER[x]; });
    return nw.length > 0 && nw.join('').length >= 3 && nw.every(function (x) { return tw.indexOf(x) !== -1; });
  }
  // Which education level a card or form shows ("Higher Secondary (12th)" is the 12th, not the 10th)
  var LEVEL_RE = [['pg', /\bmaster|\bm\.?\s?tech\b|\bmba\b|\bm\.?\s?sc\b|post ?grad|\bmca\b/i], ['ug', /\bbachelor|\bb\.?\s?tech\b|\bb\.?\s?e\b|\bb\.?\s?sc\b|\bbca\b|\bb\.?\s?com\b|under ?grad/i], ['diploma', /\bdiploma\b/i],
    ['hsc', /\b12th\b|\bxii\b|higher secondary|\bhsc\b|intermediate|senior secondary|plus two/i], ['ssc', /\b10th\b|class x\b|\bssc\b|matric|\bsecondary\b/i]];
  function levelShown(text) { for (var i = 0; i < LEVEL_RE.length; i++) if (LEVEL_RE[i][1].test(text)) return LEVEL_RE[i][0]; return null; }
  // Résumé imports put a bullet where the company goes ("Developed CWB", "Built dashboards").
  var BULLET_RE = /\b(developed|built|designed|implemented|created|led|worked on|managed|improved|engineered|automated|spearheaded|collaborated|optimi[sz]ed|deployed|maintained|wrote|analy[sz]ed|conducted|assisted|responsible for)\b/i;
  function bulletCompany(t) { return BULLET_RE.test(t.text); }
  // "SDE Intern" and "Software Development Engineer Intern" are the same title
  var ABBR = { sde: 'software development engineer', swe: 'software engineer', sse: 'senior software engineer', ds: 'data science', ml: 'machine learning', ai: 'artificial intelligence', qa: 'quality assurance', ui: 'user interface', ux: 'user experience', hr: 'human resources', pm: 'product manager', engg: 'engineering', eng: 'engineer', dev: 'developer', mgr: 'manager', jr: 'junior', sr: 'senior' };
  function titleWords(v) {
    var out = [];
    words(v).forEach(function (x) { (ABBR[x] ? ABBR[x].split(' ') : [x]).forEach(function (y) { if (!FILLER[y] && out.indexOf(y) === -1) out.push(y); }); });
    return out;
  }
  function titleOverlap(a, b) {
    var aw = titleWords(a), bw = titleWords(b);
    if (!aw.length || !bw.length) return 0;
    var hit = aw.filter(function (x) { return bw.indexOf(x) !== -1 || bw.some(function (y) { return y.length > 4 && x.length > 4 && (y.indexOf(x) === 0 || x.indexOf(y) === 0); }); }).length;
    return hit / Math.max(aw.length, Math.min(bw.length, aw.length + 2));
  }
  // A tile is a profile entry when it names the company / school, or the title with the same start month.
  // Two entries with one school (12th and 10th): the level the card shows decides.
  // the first date a card shows is its start ("04/2026 - 06/2026" starts 04/2026)
  function cardStart(text) {
    var m = /\b(\d{1,2})\/(\d{4})\b/.exec(text);
    if (m) return ('0' + m[1]).slice(-2) + '/' + m[2];
    m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{4})\b/i.exec(text);
    return m ? ('0' + (MONTHS.indexOf(m[1].toLowerCase()) + 1)).slice(-2) + '/' + m[2] : '';
  }
  // the title as a line of its own (not words picked from the company or dates)
  function titleOnCard(t, n) {
    return (t.lines || [t.text]).some(function (l) { var lw = words(l); return namedIn(n, lw) && lw.length <= words(n).length + 2; });
  }
  function tileFits(t, en) {
    if (en.level) { var lv = levelShown(t.text); if (lv && lv !== en.level) return false; }
    var tw = words(t.text);
    if (en.strong.some(function (n) { return filled(n) && namedIn(n, tw); })) return 'name';
    // same title: the same entry unless the card STARTS on a different month (no date shown is fine)
    var start = cardStart(t.text);
    var same = en.weak.some(function (n) { return filled(n) && titleOnCard(t, n); }) && (!en.date || !start || start === en.date);
    if (same) return start && en.date ? 'title+date' : 'title';
    // the company on the card is résumé text: the same start month and a similar title line is enough
    if (bulletCompany(t) && en.date && start === en.date && en.weak.some(function (n) { return filled(n) && (t.lines || [t.text]).some(function (l) { return titleOverlap(n, l) >= 0.5; }); })) return 'title+date';
    return false;
  }
  // Per family: which tile is which profile entry, which entries have no tile yet, which tiles are
  // the profile's but half-filled (fix), and which are extra and empty or half-filled (junk).
  function tilePlan(P) {
    var tb = tileBlocks(), plan = {};
    Object.keys(tb).forEach(function (fam) {
      var ents = famEntries(fam, P), taken = {};
      // Each profile entry takes its best card: complete, and with the profile's start date. Another
      // card that names the same entry is then a duplicate (listed for removal, never deleted unasked).
      // names the company > starts on the profile's month > not flagged
      var rank = function (t, k) { return (tileFits(t, ents[k]) === 'name' ? 0 : 8) + (ents[k].date && cardStart(t.text) && cardStart(t.text) !== ents[k].date ? 4 : 0) + (t.flagged ? 1 : 0); };
      for (var k0 = 0; k0 < ents.length; k0++) {
        var best = null, bestHow = false;
        tb[fam].tiles.forEach(function (t) {
          if (t.entry !== undefined) return;
          var how = tileFits(t, ents[k0]);
          if (how && (!best || rank(t, k0) < rank(best, k0))) { best = t; bestHow = how; }
        });
        if (!best) continue;
        (function (t, k, how) {
          taken[k] = true; t.entry = k;
          // your job by title and dates, but the card names another company (a résumé import misread it)
          t.wrongName = how === 'title+date' && ents[k].strong.some(filled); // dates must agree too: two jobs can share a title
          // your current job, but the card shows it ended
          t.wrongEnd = !!ents[k].current && !/present|current|till date|\bnow\b|ongoing/i.test(t.text) && /\d{1,2}\/\d{4}\s*[-–]\s*\d{1,2}\/\d{4}|\b\d{4}\s*[-–]\s*\d{4}\b/.test(t.text);
        })(best, k0, bestHow);
      }
      // cards left over that name an entry another card already is: duplicates
      tb[fam].tiles.forEach(function (t) {
        if (t.entry !== undefined) return;
        var tw = words(t.text);
        for (var k = 0; k < ents.length; k++) {
          if (!taken[k]) continue;
          // names the same company / school, or is a half-filled card with the same title
          if (ents[k].strong.some(function (n) { return filled(n) && namedIn(n, tw); }) ||
              (t.flagged && ents[k].weak.some(function (n) { return filled(n) && titleOnCard(t, n); }))) { t.dupOf = k; return; }
        }
      });
      var missing = [];
      for (var k = 0; k < ents.length; k++) if (!taken[k]) missing.push(k);
      // Which entry each open form is for: the one its own values name (a form left half-done for
      // "Acme" stays Acme), else the next entry that has no card yet.
      var used = {}, next = 0;
      var formMap = tb[fam].forms.map(function (f) {
        // what was typed or picked in it (a radio's or checkbox's own value is just its option, not data)
        var vals = Array.prototype.map.call(f.querySelectorAll('input, textarea'), function (i) { return i.type === 'checkbox' || i.type === 'radio' || i.type === 'hidden' ? '' : i.value; }).join(' ');
        // words other than months / years: the form already holds an entry (an Edit of some card)
        var holds = words(vals).some(function (x) { return !/^\d+$/.test(x) && !/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/.test(x); });
        var tw = words(vals), lvf = levelShown(vals);
        for (var k = 0; k < ents.length; k++) {
          if (used[k] || (ents[k].level && lvf && lvf !== ents[k].level)) continue;
          if (ents[k].strong.some(function (n) { return filled(n) && namedIn(n, tw); })) { used[k] = true; return k; }
        }
        if (holds) return 99; // another entry's details (a job not in the profile): never overwrite it with a different one
        while (next < missing.length && used[missing[next]]) next++;
        if (next < missing.length) { used[missing[next]] = true; return missing[next++]; }
        return 99; // nothing left for it: leave it alone
      });
      plan[fam] = {
        forms: tb[fam].forms, tiles: tb[fam].tiles, missing: missing.filter(function (k) { return !used[k]; }), missingAll: missing, formMap: formMap,
        fix: tb[fam].tiles.filter(function (t) { return t.entry !== undefined && (t.flagged || t.wrongName || t.wrongEnd); }),
        junk: tb[fam].tiles.filter(function (t) {
          if (t.entry !== undefined) return false;
          if (t.dupOf !== undefined) return true;
          // only placeholders left once "Unnamed Major", "Fields to fix: 3" and dates are taken out
          var rest = t.text.replace(/fields? to fix:?\s*\d*/ig, ' ').replace(FLAG_RE, ' ')
            .replace(/\b(unnamed|untitled|no)\s+(job title|title|name|license|licence|certificate|certification|major|degree|school|position|employer|company|entry|education|job)\b/ig, ' ')
            .replace(/[\d\/\-–:]+|present/ig, ' ');
          return (t.unnamed || t.flagged) && !words(rest).length;
        })
      };
    });
    return plan;
  }
  async function waitGone(el, ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < ms) { if (!el.isConnected || !D.isShown(el)) return true; await D.sleep(150); }
    return false;
  }
  // Press Save under an open entry form; true once the form has turned back into a tile.
  // Fields that held something when the form opened and are empty now, though we did not empty them:
  // saving would lose data the site had (a date that did not load in time, a value something else wiped).
  function lostFields(form) {
    return Array.prototype.filter.call(form.querySelectorAll('input, textarea, select'), function (i) {
      return i.__rfStart && !i.value && !i.__rfCleared && D.isShown(i);
    }).map(function (i) { var l = i.id && document.querySelector('label[for="' + i.id + '"]'); return D.clean((l && l.textContent) || i.getAttribute('aria-label') || i.name || 'a field'); });
  }
  async function saveItemForm(form) {
    var lost = lostFields(form);
    if (lost.length) { log('Save: not saving, it would lose ' + lost.slice(0, 4).map(short).join(', ') + ' that the form had'); return false; }
    // the form's own Save: the first one after its fields (not the section's Add button above them)
    var cands = buttonsIn(form.__rfBox || form).filter(function (b) { return SAVE_RE.test(btnName(b)); });
    var btn = cands.filter(function (b) { return form.contains(b) || (form.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING); })[0] || cands[0];
    if (!btn) { log('Save: no save button found in the form'); return false; }
    log('Save: pressing ' + short(btnName(btn)));
    btn.click();
    var ok = await waitGone(form, 5000);
    if (ok) { await D.waitQuiet(400, 2500); log('Save: done, the form closed'); }
    else log('Save: the site refused' + (formErrors(form).length ? ' (' + formErrors(form).join(' | ') + ')' : ' (no message shown)'));
    return ok;
  }
  // A "discard changes?" box some sites raise on Cancel: confirm it.
  function confirmDiscard() {
    var dlg = Array.prototype.filter.call(document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open], [class*="modal"], [class*="dialog"]'), function (d) { return D.isShown(d) && !d.closest('#' + D.HOST_ID); });
    for (var i = 0; i < dlg.length; i++) {
      var yes = buttonsIn(dlg[i]).filter(function (b) { return /^(yes|discard|discard changes|ok|leave|continue|yes, discard)$/i.test(btnName(b)); })[0];
      if (yes) { log('Cancel: confirming ' + short(btnName(yes)) + ' in the site\'s dialog'); yes.click(); return true; }
    }
    return false;
  }
  async function cancelItemForm(form) {
    var btn = buttonsIn(form.__rfBox || form).filter(function (b) { return CANCEL_RE.test(btnName(b)); })[0];
    if (!btn) { log('Cancel: no cancel button found'); return false; }
    btn.click();
    await D.sleep(400);
    if (isOpen(form)) confirmDiscard();
    var gone = await waitGone(form, 3000);
    log(gone ? 'Cancel: the form closed' : 'Cancel: the form is still open');
    return gone;
  }
  // Tiles of the profile's own entries that the site flags "Fields to fix": Edit, fill from the
  // profile, Save. Each entry is tried once per page.
  async function fixTiles(opts, stats) {
    var P = state.data && state.data.profile, fixed = 0;
    if (!P) return 0;
    state.fixTried = state.fixTried || {};
    for (var round = 0; round < 8 && !state.dismissed; round++) {
      var plan = tilePlan(P), fam = null, target = null;
      ['exp', 'edu'].some(function (f) {
        var pl = plan[f];
        if (!pl || pl.forms.length) return false; // a form is open there already; leave it be
        target = pl.fix.filter(function (t) { return t.edit && !state.fixTried[f + t.entry]; })[0] || null;
        if (target) fam = f;
        return !!target;
      });
      if (!target) { log('Fix: nothing (more) to fix'); break; }
      var anyOpen = function () { var tb = tileBlocks(); return Object.keys(tb).some(function (f) { return tb[f].forms.some(isOpen); }); };
      var waiting = function () { var tb = tileBlocks(); return Object.keys(tb).some(function (f) { return tb[f].forms.some(function (x) { return isOpen(x) && x.__rfSaveFailed === state.fillGen; }); }); };
      if (waiting()) { log('Fix: an entry is open for you to finish; fixing other cards after you save it (Fill again)'); break; }
      for (var wt = 0; wt < 20 && anyOpen(); wt++) await D.sleep(250);
      if (anyOpen()) { log('Fix: another form is still open on the page; not opening a second one'); break; }
      state.fixTried[fam + target.entry] = true;
      var why = [target.flagged && 'site flags it', target.wrongName && 'wrong company', target.wrongEnd && 'end date on a current job'].filter(Boolean).join(', ');
      log('Fix: card ' + short(target.label) + ' is your ' + entryName(fam, target.entry, P) + ' (' + why + '): pressing Edit');
      target.edit.click();
      await D.waitQuiet(500, 3000);
      var form = (tileBlocks()[fam] || {}).forms;
      form = form && form[0];
      if (!form) { log('Fix: no edit form appeared; skipping this card'); continue; }
      state.forceMap = {}; state.forceMap[fam] = [target.entry];
      try {
        var got = await fillInner({ top: opts.top, auto: true, verify: true, noAdd: true }, 1);
        ['filled', 'profile', 'replaced'].forEach(function (k) { stats[k] = (stats[k] || 0) + (got[k] || 0); });
      } finally { state.forceMap = null; }
      var still = (tileBlocks()[fam] || {}).forms || [];
      if (still.length) {
        var errs = formErrors(still[0]);
        log('Fix: ' + short(target.label) + ' was not saved; closing it unchanged');
        state.fixProblems = (state.fixProblems || []).concat([short(target.label) + (errs.length ? ': the site says ' + errs.join(' / ') : '')]);
        for (var si = 0; si < still.length; si++) await cancelItemForm(still[si]);
        if (((tileBlocks()[fam] || {}).forms || []).length) { log('Fix: a form is still open; stopping here so nothing else is touched'); break; }
      } else fixed++;
      await D.waitQuiet(400, 2000);
    }
    return fixed;
  }
  function entryName(fam, k, P) {
    if (fam === 'exp') { var e = M.experienceEntries(P)[k]; return e ? 'job ' + short(e.company + ', ' + e.title) : 'job #' + k; }
    if (fam === 'edu') { var l = M.filledLevels(P)[k]; return l ? 'education ' + short(l + ': ' + ((P.edu[l] || {}).school || '')) : 'education #' + k; }
    return fam + ' #' + k;
  }
  function bulletCards() {
    var P = state.data && state.data.profile;
    if (!P || !hasTileUI()) return [];
    var pl = tilePlan(P).exp;
    return pl ? pl.tiles.filter(function (t) { return t.entry === undefined && bulletCompany(t); }) : [];
  }
  // The extra tiles listed in the panel, and removing them (Oracle deletes at once, no undo).
  function junkTiles() {
    var P = state.data && state.data.profile;
    if (!P || !hasTileUI()) return [];
    var plan = tilePlan(P), out = [];
    var NAMES = { exp: 'Experience', edu: 'Education', lic: 'Licences' };
    Object.keys(plan).forEach(function (fam) { plan[fam].junk.forEach(function (t) { out.push({ fam: fam, section: NAMES[fam] + (t.dupOf !== undefined ? ' · duplicate' : ''), label: t.label || 'Empty entry', tile: t }); }); });
    return out;
  }
  async function removeJunk(which) {
    var n = 0;
    for (var guard = 0; guard < 30; guard++) {
      var list = junkTiles();
      var t = which === 'all' ? list[0] : list.filter(function (j) { return j.fam === which.fam && j.label === which.label; })[0];
      if (!t || !t.tile.del) break;
      log('Remove: ' + short(t.label) + ' (' + t.section + ')');
      t.tile.del.click();
      if (!(await waitGone(t.tile.el, 4000))) break;
      n++;
      await D.waitQuiet(300, 1500);
      if (which !== 'all') break;
    }
    return n;
  }

  var ADD_RE = {
    exp: /^\+?\s*add\b.*\b(experience|employment|job|position|work history|internship|company)\b|^\+?\s*add (another|more|new)\s*$/i,
    edu: /^\+?\s*add\b.*\b(education|qualification|degree|school)\b/i
  };
  var HEAD_RE = {
    exp: /work experience|employment|professional experience|work history|career history|internships?|^experience$|where have you worked/i,
    edu: /education|academic|qualification|where (have|did) you stud|schools? attended|colleges? attended/i
  };
  function findAddButton(fam, anchorEl) {
    var cands = Array.prototype.filter.call(document.querySelectorAll('button, [role="button"], a'), function (b) {
      if (b.closest('#' + D.HOST_ID) || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      var own = D.clean(b.innerText || b.textContent || ''), aria = D.clean(b.getAttribute('aria-label') || '');
      var t = D.clean((own + ' ' + aria).trim());
      if (!t || t.length > 60) return false;
      var plainAdd = /^\+?\s*add\s*\+?$/i.test(own) || (!own && /^add$/i.test(aria)) || (fam === 'edu' && /^\+?\s*add (another|more|new)\s*$/i.test(own));
      // "Add" alone (Workday): accept when its aria-label or the section heading above it names the section
      // the section it sits in, by real headings only (not a field's "From"/"To" caption)
      var underHeading = HEAD_RE[fam].test(D.sectionHeading(b) || '') || (function () {
        for (var n = b.parentElement, up = 0; n && up < 8; n = n.parentElement, up++) {
          var hs = Array.prototype.filter.call(n.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'), function (h) { return h.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING; });
          if (hs.length) return HEAD_RE[fam].test(D.clean(hs[hs.length - 1].textContent));
        }
        return false;
      })();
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
  // After the extension is reloaded or updated, the copy already running in an open tab is cut off:
  // every storage call then throws "Extension context invalidated". Notice it and go quiet.
  function alive() {
    try { return !!(RF.api && RF.api.runtime && RF.api.runtime.id); } catch (e) { return false; }
  }
  function retire() {
    disarm();
    state.dismissed = true;
    try { RF.ui.closePanel(); } catch (e) { /* page may have removed it */ }
  }
  // Belt and braces: whatever promise of ours fails because the extension was reloaded, swallow that one
  // error (it is expected, and only means "this copy is retired") instead of logging it as uncaught.
  if (!g.__rfQuietInstalled) {
    g.__rfQuietInstalled = true;
    var isGone = function (x) { return /extension context invalidated/i.test(String((x && (x.message || x)) || '')); };
    g.addEventListener('unhandledrejection', function (e) { if (isGone(e.reason)) { e.preventDefault(); try { retire(); } catch (er) { /* already gone */ } } });
    g.addEventListener('error', function (e) { if (isGone(e.error || e.message)) { e.preventDefault(); try { retire(); } catch (er) { /* already gone */ } } });
  }
  async function fill(opts) {
    M = RF.matcher; D = RF.dom;
    if (!alive()) { retire(); return { fields: 0 }; }
    if (state.running) return { busy: true };
    opts = opts || {};
    if (!opts.auto) { state.dismissed = false; state.adds = {}; state.addProblems = []; state.fixProblems = []; state.openProblems = []; state.fillGen = (state.fillGen || 0) + 1; } // the user pressed Fill: back on for this page
    else if (state.dismissed) return { fields: 0 };
    watchUser();
    state.running = true;
    try {
      if (!opts.auto) { state.activity = []; log('Fill pressed (ResumeFlow ' + ((RF.api.runtime.getManifest && RF.api.runtime.getManifest().version) || '') + ') on ' + location.hostname); }
      var stats = await fillInner(opts, 0).catch(function (e) {
        if (/context invalidated/i.test(String(e && e.message))) { retire(); return { fields: 0 }; }
        throw e;
      });
      if (stats && !opts.auto && hasTileUI()) {
        var fixed = await fixTiles(opts, stats);
        if (fixed) { stats.fixed = fixed; showPanel(stats); }
      }
      if (stats && stats.fields && !opts.noSettle) await settle(opts, stats);
      // never leave behind an empty form we opened
      var tbEnd = tileBlocks(), endForms = [];
      Object.keys(tbEnd).forEach(function (f) { endForms = endForms.concat(tbEnd[f].forms); });
      for (var ef = 0; ef < endForms.length; ef++) {
        var eform = endForms[ef];
        if (!eform.__rfOpened) continue;
        var ours = state.items.some(function (it) { var r = state.refs[it.uid]; var e = r && (r.el || (r.members && r.members[0])); return e && eform.contains(e) && it.source !== 'manual'; });
        if (!ours) { log('Closing an empty form ResumeFlow opened'); await cancelItemForm(eform); }
      }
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
      if (state.dismissed) return; // the user closed the panel: stop here
      var lost = dropLost();
      var next = await fillInner({ top: opts.top, auto: true, verify: true }, 1);
      late += next.filled || 0;
      ['filled', 'profile', 'saved', 'ai', 'resume'].forEach(function (s) { stats[s] += next[s] || 0; });
      if (next.aiError && !stats.aiError) stats.aiError = next.aiError;
      if (!next.filled && !lost) break;
    }
    if (late && !state.dismissed) RF.ui.toast('Filled ' + late + ' more field' + (late === 1 ? '' : 's') + ' that loaded late', 'success', 3500);
  }
  // Forget filled rows whose field the site removed or emptied, so the next pass fills them again.
  function dropLost() {
    var n = 0;
    state.items = state.items.filter(function (it) {
      if (it.saved || it.source === 'manual' || it.source === 'resume' || it.source === 'undone') return true;
      var ref = state.refs[it.uid];
      var el = ref && (ref.el || (ref.members && ref.members[0]));
      if ((it.sig && state.userSigs[it.sig]) || (el && el.__rfUser)) return true; // the user changed it; that is their answer
      if (!el || !el.isConnected) {
        if (it.sig) return true; // likely re-drawn; the next pass finds it by name and checks it
        n++; return false;
      }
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
    var uidOfSig = {};
    descs.forEach(function (d) { state.seen[d.sig] = true; state.sigOf[d.uid] = d.sig; uidOfSig[d.sig] = d.uid; });
    // The site re-drew a field we filled: same field, new element. Keep the row, point it at the new one.
    state.items = state.items.filter(function (it) {
      if (it.saved || !it.sig || scanned.els[it.uid] || !uidOfSig[it.sig]) return true;
      it.uid = uidOfSig[it.sig];
      var nr = scanned.els[it.uid];
      if (it.source === 'manual' || it.source === 'undone' || it.source === 'resume' || state.userSigs[it.sig]) return true; // an upload is never redone
      if (nr.kind === 'radio' || nr.kind === 'checkbox' || nr.kind === 'checkboxGroup') return true;
      if (filled(D.currentValue(nr))) return true;
      D.unhighlight(nr);
      return false; // re-drawn empty: the site lost the value, fill it again
    });
    var tileUI = hasTileUI(); // a step of only entry tiles still has adding, fixing and tidying to do
    if (!descs.length && !tileUI) return { fields: 0 };
    if (opts.top !== false && !opts.auto && depth === 0) RF.ui.toast('Filling ' + descs.length + ' fields…', 'info', 2500);

    var overwrite = !!settings.fill.overwrite;
    var keep = state.items.filter(function (i) { return i.source !== 'manual' && (scanned.els[i.uid] || i.saved); });
    var keepIds = {};
    keep.forEach(function (i) { keepIds[i.uid] = true; });
    var items = [];
    var stats = { fields: descs.length + (tileUI ? tileCount() : 0), filled: 0, profile: 0, saved: 0, ai: 0, resume: 0, needs: 0, skippedExisting: 0, replaced: 0, aiError: '' };

    // 1. classify everything (also already-filled fields, so repeated blocks are numbered right)
    var all = [];
    var fileDescs = descs.filter(function (d) { return d.kind === 'file'; });
    descs.forEach(function (d) {
      if (M.isSensitive(d)) return;
      var ref = scanned.els[d.uid];
      var c = d.kind === 'file' ? null : M.classify(d);
      all.push({ d: d, ref: ref, key: c ? c.key : null, score: c ? c.score : 0, hasVal: filled(D.currentValue(ref)) });
    });
    // Entry lists (cards + an entry form with its own Save): an open form is for the first profile
    // entry that has no card yet (or, while fixing a card, for that card's entry).
    var plan = hasTileUI() || state.forceMap ? tilePlan(P) : {};
    if (depth === 0 && !opts.verify) Object.keys(plan).forEach(function (f) {
      plan[f].tiles.forEach(function (t) {
        log('Card ' + short(t.label) + ' -> ' + (t.entry !== undefined ? 'your ' + entryName(f, t.entry, P) : t.dupOf !== undefined ? 'duplicate of ' + entryName(f, t.dupOf, P) : 'not in your profile') + [t.flagged && ' [site flags it]', t.wrongName && ' [wrong company]', t.wrongEnd && ' [end date on current job]'].filter(Boolean).join(''));
      });
      if (plan[f].missing.length) log(f + ': in your profile but not on the page: ' + plan[f].missing.map(function (k) { return entryName(f, k, P); }).join(', '));
      if (plan[f].forms.length) log(f + ': ' + plan[f].forms.length + ' form(s) already open');
    });
    if (plan.edu && plan.edu.forms.length) all.forEach(function (w) {
      var m = /^edu\.(ug|pg|diploma|hsc|ssc)\.(\w+)$/.exec(w.key || '');
      var e = elOf(w);
      if (m && e && plan.edu.forms.some(function (f) { return f.contains(e); })) w.key = 'edu.auto.' + m[2];
    });
    // An entry form (fields + its own Save and Cancel) in a section we could not place: never guess which
    // job or degree it is (that is how one job's details end up on another). Leave its fields alone.
    all.forEach(function (w) {
      var f = /^exp\./.test(w.key || '') ? 'exp' : /^edu\.auto\./.test(w.key || '') ? 'edu' : null;
      if (!f || plan[f] || (state.forceMap && state.forceMap[f])) return;
      var e = elOf(w);
      for (var n = e && e.parentElement, up = 0; n && up < 10; n = n.parentElement, up++) {
        var bs = buttonsIn(n);
        if (bs.some(function (b) { return SAVE_RE.test(btnName(b)) && !/^add$/i.test(btnName(b)); }) && bs.some(function (b) { return CANCEL_RE.test(btnName(b)); })) { log('Skipped ' + short(w.d.label) + ': it is in an entry form whose section could not be identified'); w.key = null; return; }
      }
    });
    Object.keys(plan).forEach(function (f) {
      plan[f].forms.forEach(function (form) {
        all.forEach(function (w) {
          var e = elOf(w);
          if (w.key && !/^(exp|edu)\./.test(w.key) && e && form.contains(e)) { log('Skipped ' + short(w.d.label) + ' in an entry form: ' + w.key + ' is not an entry field'); w.key = null; }
        });
      });
    });
    var groups = assignGroups(all);
    // Repeated job / education blocks (no cards, e.g. Workday): a block that already names a company or
    // school is THAT profile entry, wherever it sits; only empty blocks take the remaining entries in order.
    // (Matching by position alone overwrites one job with another when the order differs.)
    ['exp', 'edu'].forEach(function (fam) {
      if (plan[fam] || state.forceMap) return;
      var ents = famEntries(fam, P);
      if (!ents.length) return;
      var byG = {};
      all.forEach(function (w) {
        var f = /^exp\./.test(w.key || '') ? 'exp' : /^edu\.auto\./.test(w.key || '') ? 'edu' : null;
        if (f === fam && w.d.groupIndex !== undefined) (byG[w.d.groupIndex] = byG[w.d.groupIndex] || []).push(w);
      });
      var gs = Object.keys(byG).map(Number).sort(function (a, b) { return a - b; });
      var map = {}, used = {};
      var valOf = function (g, re) { return byG[g].filter(function (w) { return re.test(w.key); }).map(function (w) { return D.currentValue(w.ref) || ''; }).join(' '); };
      var named = function (k, tw) { return ents[k].strong.some(function (n) { return filled(n) && namedIn(n, tw); }); };
      // A job is known by its title too: a résumé import can put one employer into every row (Avature put the
      // first job's employer into all five), and matching by employer alone then left the other four rows uncorrected.
      // Title + employer first, then the same title (or a close one with the same start month), then employer.
      if (fam === 'exp') {
        var titleFits = function (g, k, loose) {
          var bt = valOf(g, /^exp\.title$/), et = ents[k].weak[0];
          if (!filled(bt) || !filled(et)) return false;
          var o = titleOverlap(bt, et);
          if (o >= 0.99 && titleWords(bt).length === titleWords(et).length) return true;
          return loose && o >= 0.6 && !!ents[k].date && monthYear(valOf(g, /^exp\.start$/)) === ents[k].date;
        };
        // by title only when the row's employer does not name another job still unplaced (then the employer wins, as before)
        var otherNamed = function (g, k) { var tw = words(valOf(g, /company/)); return tw.length && ents.some(function (e, j) { return j !== k && !used[j] && named(j, tw); }); };
        [function (g, k) { return named(k, words(valOf(g, /company/))) && titleFits(g, k, true); },
          function (g, k) { return titleFits(g, k, false) && !otherNamed(g, k); },
          function (g, k) { return titleFits(g, k, true) && !otherNamed(g, k); }].forEach(function (fits) {
          gs.forEach(function (g) {
            if (map[g] !== undefined) return;
            var hit = [];
            for (var k = 0; k < ents.length; k++) if (!used[k] && fits(g, k)) hit.push(k);
            if (hit.length === 1) { map[g] = hit[0]; used[hit[0]] = true; } // two jobs with one title: not by title
          });
        });
      }
      gs.forEach(function (g) {
        if (map[g] !== undefined) return;
        // "Other" is the site's pick for a school not in its list; the name is in the "Other …" box
        var tw = words(valOf(g, /company|school|university/)).filter(function (x) { return !/^others?$/.test(x); });
        if (!tw.length) return;
        for (var k = 0; k < ents.length; k++) if (!used[k] && named(k, tw)) { map[g] = k; used[k] = true; return; }
        map[g] = -1; // names something that is not in the profile: leave that block alone
      });
      var nxt = 0;
      gs.forEach(function (g) {
        if (map[g] !== undefined) return;
        while (nxt < ents.length && used[nxt]) nxt++;
        map[g] = nxt < ents.length ? nxt++ : -1;
        if (map[g] >= 0) used[map[g]] = true;
      });
      if (gs.some(function (g) { return map[g] !== g; })) {
        log(fam + ': blocks matched by what they name: ' + gs.map(function (g) { return '#' + (g + 1) + ' -> ' + (map[g] < 0 ? '(left alone)' : entryName(fam, map[g], P)); }).join(', '));
        gs.forEach(function (g) { byG[g].forEach(function (w) { w.d.groupIndex = map[g] < 0 ? 99 : map[g]; }); });
      }
    });
    var traceable = function (w) { return /^(exp|edu)\./.test(w.key || '') || /\b(from|to|start|end|date|month|year)\b/i.test(w.d.label || '') || w.d.datePart; };
    if (depth === 0 && !opts.verify) all.forEach(function (w) {
      if (!traceable(w)) return;
      log('Field ' + short(w.d.label + (w.d.datePart ? ' (' + w.d.datePart + ')' : '')) + ' in ' + short(w.d.section) + ' -> ' + (w.key || 'not recognised') + (w.d.groupIndex !== undefined ? ' #' + (w.d.groupIndex + 1) : '') + (w.hasVal ? ', has ' + short(D.currentValue(w.ref)) : ', empty'));
    });
    ['exp', 'edu'].forEach(function (fam) {
      var map = (state.forceMap && state.forceMap[fam]) || (plan[fam] && plan[fam].formMap);
      if (!map) return;
      if (plan[fam] && plan[fam].forms.length) log(fam + ': open form(s) are for ' + map.map(function (k) { return k === 99 ? '(nothing: left alone)' : entryName(fam, k, P); }).join(', '));
      all.forEach(function (w) {
        var f = /^exp\./.test(w.key || '') ? 'exp' : /^edu\.auto\./.test(w.key || '') ? 'edu' : null;
        if (f === fam && w.d.groupIndex !== undefined) w.d.groupIndex = map[w.d.groupIndex] !== undefined ? map[w.d.groupIndex] : 99;
      });
    });

    var work = [];
    all.forEach(function (w) {
      if (keepIds[w.d.uid]) { if (traceable(w) && depth === 0) log('  ' + short(w.d.label) + ': already filled earlier on this page'); return; } // already handled in a previous run on this page
      if (byUser(w)) { if (traceable(w)) log('  ' + short(w.d.label) + ': you changed it, left alone'); return; } // the user typed or changed this one; leave it as they set it
      if (w.d.kind === 'file') {
        if (!w.hasVal && settings.fill.attachResume && data.resumeFile && isResumeInput(w.d, fileDescs.length)) {
          // once per page: sites (Workday) swap in a fresh empty file box after an upload, ready for "another file"
          if (state.resumeUploaded === location.pathname) return;
          if (document.body && String(document.body.innerText || '').indexOf(data.resumeFile.name) !== -1) { state.resumeUploaded = location.pathname; log('Resume: ' + short(data.resumeFile.name) + ' is already on the page; not uploading again'); return; }
          w.key = 'resume'; work.push(w);
        }
        return;
      }
      if (w.hasVal && !overwrite && !siteDefaultCode(w) && w.key !== 'exp.end' && !(w.d.prompt && w.d.multi && /^skills\./.test(w.key || ''))) { // skills: add the missing ones next to existing tags
        // Something is already there and the user did not type it (byUser ran above): the site
        // pre-filled it (from a resume import, an old draft). The profile wins if it disagrees.
        var ownFill = /^(ai|profile|saved)$/.test((elOf(w) && elOf(w).getAttribute('data-rf-mark')) || ''); // written by ResumeFlow earlier, not by the user
        if (!replaceable(w) && !(ownFill && w.key && w.key !== 'resume')) { stats.skippedExisting++; if (traceable(w) && depth === 0) log('  ' + short(w.d.label + (w.d.datePart ? ' (' + w.d.datePart + ')' : '')) + ': kept ' + short(D.currentValue(w.ref)) + ' (not replaced)'); return; }
        w.existing = D.currentValue(w.ref);
      }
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
      if (state.dismissed) break;
      var w = work[i];
      var snap = D.snapshot(w.ref);
      if (w.key === 'resume') {
        try {
          if (state.resumeUploaded === location.pathname) continue;
          if (D.attachFile(w.ref.el, data.resumeFile)) {
            state.resumeUploaded = location.pathname;
            log('Resume: uploaded ' + short(data.resumeFile.name));
            items.push({ uid: w.d.uid, label: w.d.label || 'Resume upload', value: data.resumeFile.name, source: 'resume', canUndo: true, snap: snap });
            D.highlight(w.ref, 'resume'); stats.resume++;
          }
        } catch (e) { /* site blocks programmatic files — user uploads manually */ }
        continue;
      }
      var res = w.key ? M.resolve(w.key, w.d, P, ctx) : null;
      // a Month box when the profile has only the year (education: 2023): nothing to put there
      if (res && w.d.datePart && !M.datePartValues(res.values[0], w.d.datePart).length) {
        if (traceable(w)) log('  ' + short(labelFor(w.d)) + ': your profile has only ' + short(res.values[0]) + ', no ' + w.d.datePart);
        w.partMissing = true; res = null;
      }
      if (w.existing !== undefined) {
        if (!res || sameAsProfile(w.existing, res, w)) {
          if (!res) stats.skippedExisting++;
          if (traceable(w)) log('  ' + short(w.d.label + (w.d.datePart ? ' (' + w.d.datePart + ')' : '')) + ': kept ' + short(w.existing) + (res ? ' (matches your profile)' : ' (your profile has nothing for it)'));
          continue;
        }
      }
      if (!res && traceable(w) && !w.partMissing) log('  ' + short(w.d.label + (w.d.datePart ? ' (' + w.d.datePart + ')' : '')) + ' #' + ((w.d.groupIndex || 0) + 1) + ': your profile has no value for ' + w.key);
      if (res && w.d.itiWidget && /^contact\.(phone|altPhone)$/.test(w.key)) await D.setDialCountry(w.ref.el, 'in', '+91');
      if (res) {
        // Workday puts single picks (phone code) in a multi-select container; one country, not three
        w.d.__key = w.key; // apply() needs to know an education field from others (the "Other" school fallback)
        var r = await applyLimited(w, w.ref, w.key === 'countryCode' && w.d.multi ? Object.assign({}, w.d, { multi: false }) : w.d, res.values, res.numeric);
        if (!r.ok) w.failedVals = res.values;
        if (!r.ok && !r.skipped && traceable(w)) log('  could not set ' + short(labelFor(w.d)) + ' to ' + short(res.values.slice(0, 3).join(' / ')) + ' (not accepted by the box)');
        if (!r.ok && w.existing !== undefined) { stats.skippedExisting++; continue; } // could not change it: leave the site's value, no "Needs you"
        if (r.ok) {
          items.push({ uid: w.d.uid, label: labelFor(w.d), value: display(r.shown), source: 'profile', key: w.key, canUndo: true, snap: snap, was: w.existing !== undefined ? display(w.existing) : undefined });
          D.highlight(w.ref, 'profile'); stats.profile++;
          if (w.existing !== undefined) stats.replaced++;
          if (/^(exp|edu)\./.test(w.key || '')) log('Set ' + short(labelFor(w.d)) + ' = ' + short(r.shown) + (w.existing !== undefined ? ' (was ' + short(w.existing) + ')' : ''));
          if (w.ref.kind === 'select' && /country/i.test(w.key)) await D.waitQuiet(400, 2000); // let the State list reload
          continue;
        }
      }
      // Job / education block fields: a slot beyond what the profile has (3rd job) is left alone;
      // a slot for an entry we know but lack this detail for goes to "Needs you", never to AI.
      if (w.key === 'exp.end' && (M.experienceEntries(P)[w.d.groupIndex || 0] || {}).current) {
        // ongoing job: no end date. One the site put there (a résumé import) is cleared, not kept.
        if (w.hasVal && !byUser(w) && (w.ref.el && (w.ref.el.__rfCleared = true)) && D.clearField(w.ref)) {
          log('Cleared ' + short(labelFor(w.d)) + ' (current job has no end date)');
          items.push({ uid: w.d.uid, label: labelFor(w.d), value: 'Cleared (current job)', source: 'profile', key: w.key, canUndo: true, snap: snap });
          stats.profile++;
        }
        continue;
      }
      if (/^(exp\.|edu\.auto\.)/.test(w.key || '') && !res) {
        var fam = /^exp\./.test(w.key) ? M.experienceEntries(P).length : M.filledLevels(P).length;
        var needSave = elOf(w) && elOf(w).__rfNeedSave; // the site would not save the entry without it
        if ((w.d.groupIndex || 0) >= fam || (!w.d.required && !needSave)) continue;
        w.noAI = true;
      }
      leftovers.push(w);
    }

    // 3. saved answers (exact / near-exact question match)
    var stillOpen = [];
    for (var j = 0; j < leftovers.length; j++) {
      if (state.dismissed) break;
      var lw = leftovers[j];
      var ans = lw.d.label ? M.matchAnswer(lw.d.label, data.answers) : null;
      if (ans) {
        var snap2 = D.snapshot(lw.ref);
        var r2 = await applyLimited(lw, lw.ref, lw.d, [ans.a]);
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
      if ((opts.verify || opts.auto) && state.asked[w.d.sig]) return false; // asked once on this page is enough
      return !w.noAI && w.d.label && w.d.label.length >= 3 && !w.d.datePart && M.looksLikeQuestion(w.d) && !(w.d.kind === 'checkbox' && /agree|accept|consent|terms|privacy|confirm|declare|certify|acknowledge/i.test(w.d.label));
    });
    var aiAnswered = {};
    if (settings.fill.useAI && RF.providers.isReady(cfg) && aiCandidates.length && !state.dismissed) {
      RF.ui.toast('Asking ' + cfg.short + ' about ' + aiCandidates.length + ' question' + (aiCandidates.length > 1 ? 's' : '') + '…', 'info', 8000);
      try {
        aiCandidates.slice(0, 30).forEach(function (w) { state.asked[w.d.sig] = true; });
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
      if (state.dismissed) break;
      var ow = stillOpen[k];
      var a = aiAnswered[ow.d.uid];
      if (filled(a)) {
        var snap3 = D.snapshot(ow.ref);
        var r3 = await applyLimited(ow, ow.ref, ow.d, Array.isArray(a) ? a.map(String) : [String(a)]);
        if (r3.ok) {
          items.push({ uid: ow.d.uid, label: labelFor(ow.d), value: display(r3.shown), source: 'ai', canUndo: true, canSave: true, snap: snap3 });
          D.highlight(ow.ref, 'ai'); stats.ai++;
          continue;
        }
      }
      // 5. Ask the user — only for fields that matter (labelled, or required)
      if ((ow.d.label && ow.d.label.length >= 2) || ow.d.required) {
        if (ow.d.kind === 'checkbox' && !ow.d.required) continue;
        items.push({ uid: ow.d.uid, label: labelFor(ow.d) || ow.d.placeholder || ow.d.name, source: 'manual', canSave: !ow.noAI && ow.d.groupIndex === undefined && !ow.d.datePart && (M.looksLikeQuestion(ow.d) || ow.d.kind !== 'text'), hint: elOf(ow) && elOf(ow).__rfNeedSave ? 'Needed to save this entry' : ow.d.required ? 'Required — fill this in on the page' : 'Fill this in on the page' });
        D.highlight(ow.ref, 'manual');
        stats.needs++;
      }
    }

    items.forEach(function (it) { it.sig = state.sigOf[it.uid]; });
    state.items = keep.concat(items).sort(function (x, y) { return uidNum(x.uid) - uidNum(y.uid); });
    state.refs = Object.assign({}, state.refs, scanned.els);
    stats.filled = stats.profile + stats.saved + stats.ai + stats.resume;

    // 5b. Oracle-style entry forms we just filled: press Save so they become tiles.
    var savedAny = false, savedFam = {};
    for (var fi = 0; fi < 2; fi++) {
      var fam2 = ['exp', 'edu'][fi], pl2 = plan[fam2];
      if (!pl2 || state.dismissed) continue;
      for (var fj = 0; fj < pl2.forms.length; fj++) {
        var form = pl2.forms[fj];
        if (form.__rfSaveFailed === state.fillGen) continue; // already refused this Fill; it is waiting for the user
        var mine = keep.concat(items).filter(function (it) { var r = scanned.els[it.uid]; var e = r && (r.el || (r.members && r.members[0])); return e && form.contains(e); });
        // save when we filled something in it, or when it is one of the profile's entries and already
        // complete as far as we can tell (a form left open before, e.g. across a page reload)
        var filledHere = mine.some(function (it) { return it.source !== 'manual'; });
        var leftOpenDone = pl2.formMap[fj] !== 99 && !mine.some(function (it) { return it.source === 'manual'; }) &&
          Array.prototype.some.call(form.querySelectorAll('input:not([type="checkbox"]), textarea'), function (i) { return D.isShown(i) && i.value; });
        if (!filledHere && !leftOpenDone) continue;
        if (await saveItemForm(form)) {
          savedAny = true;
          // only a save for an entry that had no card should make the missing list shorter
          if (pl2.missingAll.indexOf(pl2.formMap[fj]) !== -1) savedFam[fam2] = true;
          mine.forEach(function (it) { it.saved = true; it.canUndo = false; });
          state.items = state.items.filter(function (it) { return !(it.saved && it.source === 'manual'); });
        } else {
          (state.addFailed || (state.addFailed = {}))[fam2] = true; // it would not save (site wants more): add no more
          if (form.__rfOpened) {
            // we opened it and the site wants something the profile does not have: close it, say what
            var missW = Array.prototype.filter.call(form.querySelectorAll('input, textarea, select'), function (i) { return D.isShown(i) && i.type !== 'checkbox' && !i.value; })
              .map(function (i) { return all.filter(function (w) { return elOf(w) === i; })[0]; }).filter(function (w0) { return w0 && w0.d.label; });
            var miss = missW.map(function (w0) { return labelOnly(w0); });
            // why each one is empty: not in the site's list, only a year in the profile, or not in the profile
            var why = missW.map(function (w0) {
              if (w0.failedVals) return labelOnly(w0) + ' (' + short(w0.failedVals[0]) + ' is not in the site\'s list)';
              if (w0.partMissing) return labelOnly(w0) + ' (your profile has only the year)';
              return labelOnly(w0) + (w0.key ? ' (not in your profile)' : '');
            });
            var siteSays = formErrors(form)[0];
            var what = fam2 === 'exp' ? 'a job' : 'an education entry';
            if (filledHere) {
              // keep what we filled: leave the form open and point at what it still needs, so the user
              // picks those and presses Save instead of typing the whole entry again
              form.__rfSaveFailed = state.fillGen;
              var saveBtn = buttonsIn(form.__rfBox || form).filter(function (b) { return SAVE_RE.test(btnName(b)); }).pop();
              log('Add: the site would not save the new entry' + (miss.length ? ' (empty: ' + miss.join(', ') + ')' : '') + '; leaving it open for you to finish');
              missW.forEach(function (w0) {
                var e0 = elOf(w0); if (e0) e0.__rfNeedSave = true; // later passes keep listing it
                var row = state.items.filter(function (it) { return it.uid === w0.d.uid; })[0];
                if (row && row.source !== 'manual') return;
                if (row) state.items.splice(state.items.indexOf(row), 1);
                state.items.unshift({ uid: w0.d.uid, label: labelFor(w0.d), source: 'manual', hint: 'Needed to save this entry' + (w0.partMissing ? ' (your profile has only the year)' : '') });
                D.highlight(w0.ref, 'manual');
                stats.needs++;
              });
              state.openProblems = (state.openProblems || []).concat([what + ' is filled in and left open' + (siteSays ? ' (the site says: ' + siteSays.replace(/\.$/, '') + ')' : '') + ': fill ' + (miss.length ? miss.slice(0, 4).join(', ') : 'what the site marks') + ', then press ' + (saveBtn ? short(btnName(saveBtn)) : 'Save')]);
            } else {
              log('Add: the site would not save the new entry' + (miss.length ? ' (missing: ' + miss.join(', ') + ')' : '') + '; closing it');
              await cancelItemForm(form);
              state.addProblems = (state.addProblems || []).concat([what + ' (' + (siteSays ? siteSays.replace(/\.$/, '') + '; ' : '') + (why.length ? 'empty: ' + why.slice(0, 4).join(', ') : 'the site wants more') + ')']);
            }
          }
        }
      }
    }
    if (savedAny) {
      var missBefore = { exp: plan.exp ? plan.exp.missingAll.length : 0, edu: plan.edu ? plan.edu.missingAll.length : 0 };
      plan = tilePlan(P);
      ['exp', 'edu'].forEach(function (f) {
        // saved, yet nothing more of the profile is on the page: we cannot tell the cards apart; add no more
        if (savedFam[f] && plan[f] && plan[f].missingAll.length >= missBefore[f]) (state.addFailed || (state.addFailed = {}))[f] = true;
      });
    }

    // 6. More jobs / degrees in the profile than blocks on the form → click "Add" and go again.
    // Also when the section has no block yet (Workday shows only an "Add" button at first).
    if (settings.fill.addEntries !== false && depth < 14 && !state.dismissed && !opts.noAdd) {
      // A click that produced no recognisable block is not repeated on this page (no runaway adding).
      var tried = state.addFailed || (state.addFailed = {});
      var more = null;
      var expN = M.experienceEntries(P).length, eduN = M.filledLevels(P).length;
      var levelEdu = all.some(function (w) { return /^edu\.(ssc|hsc|diploma|ug|pg)\./.test(w.key || ''); });
      // tile families: add while a profile entry has no tile and no form is open
      var tileNeed = function (f) { var p2 = plan[f]; return p2 ? p2.missing.length > 0 && !p2.forms.some(isOpen) : null; };
      var needExp = tileNeed('exp'), needEdu = tileNeed('edu');
      if (!tried.exp && (needExp === null ? expN > groups.exp : needExp)) more = 'exp';
      else if (!tried.edu && (needEdu === null ? eduN > groups.edu && (groups.edu >= 1 || !levelEdu) : needEdu)) more = 'edu';
      var onPage = function (f, n) { return plan[f] ? n - plan[f].missing.length : groups[f]; }; // card lists: entries shown as cards
      var expOn = onPage('exp', expN), eduOn = onPage('edu', eduN);
      if (!more && (expN > expOn || eduN > eduOn)) log('Add: not adding (jobs on page ' + expOn + ' of ' + expN + ', education ' + eduOn + ' of ' + eduN + (tried.exp ? ', jobs: an earlier add did not work' : '') + (tried.edu ? ', education: an earlier add did not work' : '') + ')');
      if (more) {
        var famRe = more === 'exp' ? /^exp\./ : /^edu\.auto\./;
        var famFields = all.filter(function (w) { return w.key && famRe.test(w.key); });
        var lastOfFam = famFields.slice().sort(byPage).pop();
        var anchor = lastOfFam && (lastOfFam.ref.el || (lastOfFam.ref.members && lastOfFam.ref.members[0]));
        var btn = findAddButton(more, anchor);
        state.adds = state.adds || {};
        if (btn && plan[more] && (state.adds[more] || 0) >= (more === 'exp' ? expN : eduN)) { tried[more] = true; btn = null; } // never more adds than profile entries
        if (!btn) log('Add: no "Add" button found for ' + (more === 'exp' ? 'jobs' : 'education') + ' (' + groups[more] + ' on the page, ' + (more === 'exp' ? expN : eduN) + ' in your profile)');
        if (btn) {
          state.adds[more] = (state.adds[more] || 0) + 1;
          var beforeN = familyCount(famRe); // fields now (a saved form's fields are gone again)
          var formsBefore = ((tileBlocks()[more] || {}).forms || []).slice();
          log('Add: pressing ' + short(btnName(btn)) + ' for ' + (plan[more] ? entryName(more, plan[more].missing[0], P) : more));
          btn.click();
          await D.sleep(400);
          var newForms = ((tileBlocks()[more] || {}).forms || []).filter(function (f) { return formsBefore.indexOf(f) === -1; });
          newForms.forEach(function (f) { f.__rfOpened = true; f.__rfFam = more; });
          log('Add: ' + (newForms.length ? 'a new form opened' : 'no new form found after pressing it'));
          // wait for the new block to render; if nothing appears, don't click again
          var grew = await waitForFamily(famRe, beforeN, 5000);
          if (!grew) tried[more] = true;
          var next = await fillInner({ top: opts.top, auto: true }, depth + 1);
          ['filled', 'profile', 'saved', 'ai', 'resume', 'needs', 'skippedExisting', 'replaced'].forEach(function (s) { stats[s] += next[s] || 0; });
          stats.fields = Math.max(stats.fields, next.fields || 0);
          if (next.aiError) stats.aiError = next.aiError;
          if (depth === 0) afterTopFill(opts, stats, settings);
          return stats;
        }
      }
    }

    if (settings.fill.showPanel !== false && (state.items.length || stats.fields) && !state.dismissed) showPanel(stats);
    if (!opts.verify && (!opts.auto || stats.filled) && !state.dismissed) {
      var msg = 'Filled ' + stats.filled + ' field' + (stats.filled === 1 ? '' : 's') + (stats.needs ? ', ' + stats.needs + ' need you' : '') + (stats.replaced ? '. Replaced ' + stats.replaced + ' the site had filled differently' : '') + (stats.skippedExisting ? '. Kept ' + stats.skippedExisting + ' already filled' : '');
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
    if (state.dismissed) return;
    armAutoFill(settings);
    // Fields that rendered while we were busy produce no new DOM changes later; look once more.
    setTimeout(checkForNewFields, 1500);
    if (opts.top !== false && stats.filled && !state.tracked && settings.fill.trackApplications !== false) {
      state.tracked = true;
      sendBg({ type: 'RF_TRACK', app: { url: location.origin + location.pathname, company: guessCompany(), role: guessRole(), filled: stats.filled } }).catch(function () {});
    }
  }

  // Repeated blocks get their heading, so five "Country" rows say which job they belong to.
  function labelOnly(w) { return String(w.d.label || '') + (w.d.datePart ? ' (' + w.d.datePart + ')' : ''); }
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
      if (!alive()) { retire(); return; }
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
    if (!alive()) { retire(); return; }
    if (state.running || !state.observer || state.dismissed) return;
    // the user is scrolling or typing: what changed is probably their doing (a list they opened, a field
    // the site redrew as they typed). Look again once they pause, instead of jumping to it now.
    if (Date.now() - (state.lastUserAt || 0) < 2500) { clearTimeout(state.recheck); state.recheck = setTimeout(checkForNewFields, 1500); return; }
    var s = D.scan();
    var act = document.activeElement;
    var fresh = s.descs.filter(function (d) {
      if (state.seen[d.sig] || state.userSigs[d.sig] || d.kind === 'file' || M.isSensitive(d)) return false;
      var el = s.els[d.uid] && (s.els[d.uid].el || (s.els[d.uid].members || [])[0]);
      // a search box inside an open dropdown list, or the field the user is in: not a new field to fill
      if (el && (el === act || (el.closest && el.closest('[role="listbox"], [role="menu"], [role="grid"], [role="tooltip"]')))) return false;
      return !filled(D.currentValue(s.els[d.uid])) && M.classify(d);
    });
    s.descs.forEach(function (d) { state.seen[d.sig] = true; state.sigOf[d.uid] = d.sig; });
    if (fresh.length) fill({ auto: true }).catch(function (e) { if (/context invalidated/i.test(String(e && e.message))) retire(); }); // nobody awaits this one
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
    else {
      // from the rows, not this run's counts: the late-field pass redraws the panel, and ↺ undoes
      var replaced = state.items.filter(function (i) { return i.was !== undefined && i.source === 'profile'; }).length;
      var kept = runStats && runStats.skippedExisting;
      var parts = [];
      if (replaced) parts.push('Replaced ' + replaced + ' value(s) the site had filled that did not match your profile (↺ puts one back).');
      if (kept) parts.push('Kept ' + kept + ' answer(s) already on the page that your profile has nothing for. "Overwrite" in Settings replaces those too.');
      if (state.fixProblems && state.fixProblems.length) parts.push('Could not save ' + state.fixProblems.slice(0, 3).join('; ') + '. Fix ' + (state.fixProblems.length === 1 ? 'it' : 'them') + ' on the page.');
      if (state.openProblems && state.openProblems.length) parts.push('Almost done: ' + state.openProblems.slice(0, 2).join('; ') + '.');
      if (state.addProblems && state.addProblems.length) parts.push('Could not add ' + state.addProblems.slice(0, 3).join('; ') + '. Add ' + (state.addProblems.length === 1 ? 'it' : 'them') + ' with the site\'s Add button.');
      var odd = bulletCards();
      if (odd.length) parts.push(odd.length + ' entr' + (odd.length === 1 ? 'y shows' : 'ies show') + ' résumé text as the company (' + odd.slice(0, 2).map(function (t) { return '“' + t.label.slice(0, 40) + '”'; }).join(', ') + '). Add ' + (odd.length === 1 ? 'that job' : 'those jobs') + ' to your profile, then Fill again.');
      if (parts.length) s.note = parts.join(' ');
    }
    s.auto = !!state.observer;
    RF.ui.showPanel({ items: state.items, stats: s, handlers: handlers, junk: junkTiles(), activity: (state.activity || []).slice() });
  }

  async function saveAnswer(item) {
    if (!alive()) { retire(); return false; } // a panel left over from before the extension was reloaded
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
      state.dismissed = true; // stops a fill in progress, and nothing automatic reopens the panel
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
    removeJunk: function (which) {
      return removeJunk(which).then(function (n) {
        showPanel();
        // many sites (Oracle) keep the change only once the step is saved; reloading brings the old entries back
        if (n) RF.ui.toast('Removed ' + n + ' entr' + (n === 1 ? 'y' : 'ies') + '. Press Next or Save on the site so it keeps this; reloading first brings them back.', 'success', 8000);
        else RF.ui.toast('Could not remove that entry. Remove it on the page.', 'warn');
      });
    },
    fillAgain: function () {
      if (!alive()) { retire(); return; }
      fill({}).then(function (s) { if (s && s.fields === 0) { showPanel(); RF.ui.toast('No new fields found on this step.', 'info'); } }, function (e) { if (!alive()) retire(); else RF.ui.toast('Fill failed: ' + ((e && e.message) || e), 'error'); });
    }
  };

  function clear() {
    RF.ui.closePanel();
    RF.dom.unhighlightAll();
    disarm();
    Object.keys(state.refs).forEach(function (k) {
      var r = state.refs[k];
      [r.el].concat(r.members || []).forEach(function (e) { if (e) { delete e.__rfUser; delete e.__rfSigTried; } });
    });
    state.items = []; state.refs = {}; state.seen = {}; state.addFailed = {}; state.asked = {}; state.userSigs = {}; state.lastField = null; state.fixTried = {};
    return { cleared: true };
  }

  RF.run = async function (cmd) {
    cmd = cmd || {};
    M = RF.matcher; D = RF.dom;
    try {
      if (cmd.type === 'fill') return await fill({ top: cmd.top });
      if (cmd.type === 'scan') { var s = RF.dom.scan(); return { fields: s.descs.length }; }
      if (cmd.type === 'clear') return clear();
      if (cmd.type === 'panel') {
        if (!state.items.length) return { items: 0 };
        showPanel();
        return { items: state.items.length };
      }
      if (cmd.type === 'toast') { RF.ui.toast(cmd.message, cmd.level || 'info', cmd.ms); return { ok: true }; }
      return { ok: true };
    } catch (e) {
      return { error: (e && e.message) || String(e) };
    }
  };
})(globalThis);
