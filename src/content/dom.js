// ResumeFlow DOM layer: finds form fields (incl. open shadow roots, radio groups and
// custom dropdowns), builds descriptors for the matcher, and fills values in a way
// React / Angular / Vue forms register.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};
  var HOST_ID = 'resumeflow-ui-host';

  var CONTROL_SEL = 'input, textarea, select, [role="combobox"], [role="radio"], [role="checkbox"], button[aria-haspopup="listbox"], [contenteditable="true"][role="textbox"]';
  var SKIP_TYPES = { hidden: 1, submit: 1, button: 1, reset: 1, image: 1, search: 1, range: 1, color: 1 };

  function clean(t) {
    return String(t || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\*+/g, ' ')
      .replace(/\((required|optional|mandatory)\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);
  }

  // Text of a node without the text of form controls / option lists inside it.
  function textOf(node) {
    if (!node) return '';
    if (!node.querySelector || !node.querySelector('select, option, input, textarea, [role="listbox"], svg, script, style')) return clean(node.textContent);
    var c = node.cloneNode(true);
    c.querySelectorAll('select, option, input, textarea, [role="listbox"], svg, script, style, button').forEach(function (n) { n.remove(); });
    return clean(c.textContent);
  }

  function rootOf(el) { return el.getRootNode ? el.getRootNode() : document; }
  function byId(el, id) {
    var r = rootOf(el);
    return (r.getElementById ? r.getElementById(id) : null) || document.getElementById(id);
  }

  function isShown(el) {
    if (!el || !el.isConnected) return false;
    var rects = el.getClientRects();
    if (!rects.length) return false;
    var st = getComputedStyle(el);
    if (st.visibility === 'hidden' || st.display === 'none') return false;
    return true;
  }
  function hasSize(el, min) {
    var r = el.getBoundingClientRect();
    return r.width >= min && r.height >= min;
  }

  function isOurs(el) {
    var r = rootOf(el);
    return (r && r.host && r.host.id === HOST_ID) || (el.closest && el.closest('#' + HOST_ID));
  }

  var CTRL = 'input:not([type="hidden"]), select, textarea, [role="combobox"], button[aria-haspopup="listbox"]';
  function controlsIn(node) {
    if (!node || !node.querySelectorAll) return 0;
    return (node.matches && node.matches(CTRL) ? 1 : 0) + node.querySelectorAll(CTRL).length;
  }

  // A label's text without a hidden screen-reader copy of the field's value or placeholder
  // (Avature: <label>Institution<span class="screenReaderVisibility">Select an option</span></label>
  // read as "InstitutionSelect an option"). Other hidden text in a label is kept.
  var SR_SEL = '.sr-only, .visually-hidden, .visuallyhidden, .screen-reader-text, [class*="screenReader" i]';
  function labelText(node, el) {
    if (!node || !node.querySelector || !node.querySelector(SR_SEL)) return textOf(node);
    var own = el && el.tagName === 'SELECT' && el.selectedIndex >= 0 && el.options[el.selectedIndex] ? clean(el.options[el.selectedIndex].text) : clean(el && el.value);
    var c = node.cloneNode(true), cut = false;
    c.querySelectorAll(SR_SEL).forEach(function (n) {
      var t = clean(n.textContent);
      if (t && (/^(select|choose|pick)\b.{0,20}$/i.test(t) || (own && t === own))) { n.remove(); cut = true; }
    });
    var out = cut ? textOf(c) : '';
    return out || textOf(node);
  }

  function findLabel(el) {
    var t;
    var lb = el.getAttribute('aria-labelledby');
    if (lb) {
      t = clean(lb.split(/\s+/).map(function (id) { var n = byId(el, id); return n && n !== el ? labelText(n, el) : ''; }).join(' '));
      if (t) return t;
    }
    t = clean(el.getAttribute('aria-label'));
    if (t && !/^(select|choose|search|type)\b/i.test(t)) return t;
    if (el.labels && el.labels.length) {
      t = clean(Array.prototype.map.call(el.labels, function (l) { return labelText(l, el); }).join(' '));
      if (t) return t;
    }
    if (el.id) {
      var l2 = rootOf(el).querySelector && rootOf(el).querySelector('label[for="' + cssEsc(el.id) + '"]');
      if (l2) { t = labelText(l2, el); if (t) return t; }
    }
    var wrap = el.closest && el.closest('label');
    if (wrap) { t = textOf(wrap); if (t) return t; }
    // Walk up: nearest previous sibling without controls that has short text.
    var node = el;
    for (var lvl = 0; lvl < 5 && node && node.parentElement; lvl++) {
      var sib = node.previousElementSibling, hops = 0;
      while (sib && hops < 3) {
        if (!controlsIn(sib) && sib.id !== HOST_ID) {
          t = textOf(sib);
          if (t && t.length <= 160) return t;
        }
        if (controlsIn(sib)) break;
        sib = sib.previousElementSibling; hops++;
      }
      node = node.parentElement;
      if (node && controlsIn(node) > 3) break;
    }
    // Shadow host label (custom elements)
    var r = rootOf(el);
    if (r && r.host) {
      t = clean(r.host.getAttribute('label') || r.host.getAttribute('aria-label'));
      if (t) return t;
      var hl = findLabel(r.host);
      if (hl) return hl;
    }
    return clean(el.getAttribute('title') || '');
  }

  // Many forms mark required fields only with a "*" in the label (no required attribute).
  function starred(el) {
    var nodes = [];
    var lb = el.getAttribute('aria-labelledby');
    if (lb) lb.split(/\s+/).forEach(function (id) { var n = byId(el, id); if (n) nodes.push(n); });
    if (el.labels) Array.prototype.forEach.call(el.labels, function (l) { nodes.push(l); });
    if (el.id && rootOf(el).querySelector) { var lf = rootOf(el).querySelector('label[for="' + cssEsc(el.id) + '"]'); if (lf) nodes.push(lf); }
    var wrap = el.closest && el.closest('label, [role="group"]');
    if (wrap) nodes.push(wrap);
    return nodes.some(function (n) {
      var t = (n.textContent || '').replace(/\s+/g, ' ').trim();
      return /\*\s*$/.test(t) || /^\*/.test(t) || !!(n.querySelector && n.querySelector('.required, [class*="required" i], abbr[title*="required" i]'));
    });
  }

  function cssEsc(s) { return (g.CSS && CSS.escape) ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'); }

  function groupLabel(container, first) {
    if (!container) return findLabel(first);
    var lb = container.getAttribute && container.getAttribute('aria-labelledby');
    if (lb) { var t0 = clean(lb.split(/\s+/).map(function (id) { var n = byId(container, id); return n ? textOf(n) : ''; }).join(' ')); if (t0) return t0; }
    var al = container.getAttribute && clean(container.getAttribute('aria-label'));
    if (al) return al;
    var lg = container.querySelector && container.querySelector('legend');
    if (lg) { var t1 = textOf(lg); if (t1) return t1; }
    // text before the first option inside the container ("Gender" + options layout)
    var firstText = container.firstElementChild;
    if (firstText && !controlsIn(firstText) && !firstText.contains(first)) { var t2 = textOf(firstText); if (t2 && t2.length <= 250) return t2; }
    // previous sibling text of the container
    var node = container;
    for (var lvl = 0; lvl < 4 && node; lvl++) {
      var sib = node.previousElementSibling, hops = 0;
      while (sib && hops < 3) {
        if (!controlsIn(sib)) { var t = textOf(sib); if (t && t.length <= 250) return t; }
        else break;
        sib = sib.previousElementSibling; hops++;
      }
      node = node.parentElement;
      if (node && controlsIn(node) > 12) break;
    }
    return findLabel(first);
  }

  // A labelled block of several fields is a section too, when no heading is closer (Avature:
  // <p id="x-label">Work Experience</p><div role="group" aria-labelledby="x-label"> with the job rows).
  // Not a single field's own group (a date's Month/Year, a radio or checkbox question).
  function groupName(node, el) {
    if (!node.getAttribute || !/^(group|region)$/.test(node.getAttribute('role') || '')) return '';
    var lb = node.getAttribute('aria-labelledby');
    var t = lb ? clean(lb.split(/\s+/).map(function (id) { var n = byId(node, id); return n && !n.contains(el) ? textOf(n) : ''; }).join(' ')) : clean(node.getAttribute('aria-label'));
    // only a block whose name changes what its fields mean; other groups keep the heading above
    if (!t || t.length > 60 || !/experience|employment|work history|career|internship|education|academic|qualification|schooling/i.test(t)) return '';
    var fields = Array.prototype.filter.call(node.querySelectorAll('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"]), select, textarea'), isShown);
    return fields.length >= 3 ? t : '';
  }

  var HEAD_SEL = 'h1,h2,h3,h4,h5,h6,legend,[role="heading"],[class*="section-title"],[class*="sectionTitle"],[class*="section-header"],[class*="sectionHeader"],[data-automation-id*="Header"]';
  // Component libraries nest a field 15–25 boxes deep (Oracle's date pickers), so look far enough up.
  function sectionHeading(el) {
    var node = el.parentElement;
    for (var i = 0; i < 30 && node && node !== document.body; i++) {
      var hs = node.querySelectorAll(HEAD_SEL), best = null;
      for (var j = 0; j < hs.length; j++) {
        var h = hs[j];
        if (h.contains(el)) continue;
        if (h.tagName === 'LEGEND' && h.parentElement && h.parentElement.contains(el)) continue; // the field's own caption ("To"), not a section
        if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) best = h; // h is before el
      }
      if (best) { var t = textOf(best); if (t && t.length <= 120) return t; }
      var gl = groupName(node, el);
      if (gl) return gl;
      node = node.parentElement;
    }
    var r = rootOf(el);
    if (r && r.host) return sectionHeading(r.host);
    var hs2 = document.querySelectorAll(HEAD_SEL), last = null;
    for (var k = 0; k < hs2.length; k++) if (!hs2[k].contains(el) && (hs2[k].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) last = hs2[k];
    var lt = last && textOf(last);
    return lt && lt.length <= 120 ? lt : '';
  }

  function nearbyText(el) {
    var node = el.parentElement;
    for (var i = 0; i < 4 && node && node !== document.body; i++) {
      var t = textOf(node);
      if (t.length > 3 && t.length < 400) return t.slice(0, 300);
      node = node.parentElement;
    }
    return '';
  }

  // Collect all candidate elements across document + open shadow roots.
  function collect(root, out, depth) {
    if (depth > 6) return;
    var list = root.querySelectorAll(CONTROL_SEL);
    for (var i = 0; i < list.length; i++) out.push(list[i]);
    var all = root.querySelectorAll('*');
    for (var k = 0; k < all.length; k++) {
      if (all[k].shadowRoot && all[k].id !== HOST_ID) collect(all[k].shadowRoot, out, depth + 1);
    }
  }

  // The counter lives on RF (not in this closure) so re-injecting the script never reuses ids.
  function uid(el) {
    if (!el.__rfUid) { RF._uidSeq = (RF._uidSeq || 0) + 1; el.__rfUid = 'f' + RF._uidSeq; }
    return el.__rfUid;
  }

  function optionTextFor(el) {
    var t = '';
    if (el.labels && el.labels.length) t = textOf(el.labels[0]);
    if (!t) { var w = el.closest('label'); if (w) t = textOf(w); }
    if (!t && el.id) { var l = rootOf(el).querySelector && rootOf(el).querySelector('label[for="' + cssEsc(el.id) + '"]'); if (l) t = textOf(l); }
    if (!t) t = clean(el.getAttribute('aria-label'));
    if (!t && el.nextSibling) t = clean(el.nextSibling.textContent);
    if (!t && el.parentElement) t = textOf(el.parentElement);
    return t || el.value || '';
  }

  function commonAncestor(els) {
    if (!els.length) return null;
    var a = els[0].parentElement;
    while (a && !els.every(function (e) { return a.contains(e); })) a = a.parentElement;
    return a;
  }

  function baseDesc(el, kind) {
    return {
      uid: uid(el), kind: kind,
      inputType: (el.type || '').toLowerCase(),
      tag: el.tagName,
      name: el.getAttribute('name') || '',
      id: el.id || '',
      placeholder: clean(el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || ''),
      autocomplete: el.getAttribute('autocomplete') || '',
      required: !!(el.required || el.getAttribute('aria-required') === 'true'),
      maxLength: el.maxLength > 0 ? el.maxLength : 0,
      min: el.getAttribute('min') || '', step: el.getAttribute('step') || '',
      pattern: el.getAttribute('pattern') || '',
      itiWidget: !!(el.closest && el.closest('.iti, .intl-tel-input, .react-tel-input, .PhoneInput')),
      attrs: ATTRS.map(function (a) { return el.getAttribute(a) || ''; }).join(' ').trim()
    };
  }
  // Framework / ATS attributes that often carry the field meaning (Workday, Angular, test ids…)
  var ATTRS = ['data-automation-id', 'formcontrolname', 'ng-model', 'data-qa', 'data-testid', 'data-test', 'data-field', 'data-name', 'data-ui'];

  // ---------- split date fields (Day / Month / Year boxes or selects) ----------
  var PART_RE = { day: /^(dd|day|date)$/i, month: /^(mm|month|mon|mmm)$/i, year: /^(yyyy|yy|year)$/i };
  function partOf(el, label) {
    var cands = [label, el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('data-automation-id'),
      (el.getAttribute('name') || '').split(/[_\-.\[\]]/).pop(), (el.id || '').split(/[_\-.]/).pop()];
    for (var i = 0; i < cands.length; i++) {
      var c = clean(cands[i]).replace(/^date ?section ?/i, '').replace(/[^a-z]/gi, '');
      if (!c) continue;
      for (var k in PART_RE) if (PART_RE[k].test(c)) return k;
      var tail = /date(day|month|year)$/i.exec(c); // "End Date Year"
      if (tail) return tail[1].toLowerCase();
    }
    return null;
  }
  function D_clean(s) { return clean(s); }
  // "Start Date" for a Month / Year box: from aria-labelledby, else the label of the row it sits in
  function rowDateLabel(el) {
    var ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    for (var i = 0; i < ids.length; i++) {
      var n = byId(el, ids[i]), t = n && clean(n.textContent);
      if (t && /\bdate\b|\bfrom\b|\bto\b|start|end|joining|leaving/i.test(t) && !/^(month|year|day)$/i.test(t)) return t.replace(/\*/g, '').trim();
    }
    for (var p = el.parentElement, up = 0; p && up < 12; p = p.parentElement, up++) {
      if (p.querySelectorAll('input, select, textarea').length > 3) break; // left the date row
      var cap = p.querySelector('legend, .input-row__label, [class*="row__label"], [class*="group-label"], label');
      var ct = cap && clean(cap.textContent).replace(/\*/g, '').trim();
      if (ct && /\bdate\b|\bfrom\b|\bto\b|start|end/i.test(ct) && !/^(month|year|day)$/i.test(ct)) return ct;
    }
    return '';
  }
  // the date part an id / name spells out anywhere in it, not only at the end
  function idPart(el) {
    var src = [el.id || '', el.getAttribute('name') || '', el.getAttribute('aria-labelledby') || ''].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2');
    var segs = src.split(/[\s_\-.\[\]]+/).filter(Boolean);
    for (var i = 0; i < segs.length; i++) for (var k in PART_RE) if (k !== 'day' && PART_RE[k].test(segs[i])) return k;
    if (segs.some(function (x) { return /^(dd|day)$/i.test(x); })) return 'day';
    return null;
  }
  // Empty a field we filled or the site pre-filled (a current job's end date): the widget's own ×, else the value.
  function clearField(ref) {
    var el = ref.el;
    if (!el) return false;
    if (ref.kind === 'select') { el.selectedIndex = 0; fire(el, 'change'); return true; }
    var box = el.closest('.cx-select-container, [class*="select-container"], [class*="input-field-container"]') || el.parentElement;
    var x = box && Array.prototype.filter.call(box.querySelectorAll('button, [role="button"], icon-clear, [class*="clear"]'), function (b) {
      return /clear|remove value|remove/i.test((b.getAttribute('aria-label') || b.getAttribute('title') || '') + ' ' + String(b.className || ''));
    })[0];
    if (x) { clickLike(x); return true; }
    setNative(el, ''); fire(el, 'input'); fire(el, 'change');
    return true;
  }
  function dateGroupLabel(el) {
    var node = el.parentElement;
    for (var i = 0; i < 4 && node; i++) {
      var parts = Array.prototype.filter.call(node.querySelectorAll('input, select'), function (x) { return !!partOf(x, ''); });
      var total = controlsIn(node);
      if (parts.length >= 2 && parts.length <= 3 && total === parts.length) {
        var t = groupLabel(node, parts[0]);
        if (t && !PART_RE.day.test(t) && !PART_RE.month.test(t) && !PART_RE.year.test(t)) return t;
      }
      if (total > parts.length) break; // reached a container holding other fields: not a date group
      node = node.parentElement;
    }
    return '';
  }
  function looksLikeDate(el, label) {
    var t = (label + ' ' + (el.getAttribute('placeholder') || '') + ' ' + (el.className || '') + ' ' + (el.name || '')).toLowerCase();
    return /dd|mm|yyyy|date|dob|birth|datepicker|picker|calendar/.test(t);
  }

  // ---------- custom dropdowns that hide a real <select> ----------
  // select2, chosen, bootstrap-select, iCIMS and many ATS skins hide the real <select> and
  // draw their own box next to it. We fill the real select (reliable, keeps the form's value)
  // and then make the drawn box show it.
  var WIDGET_SEL = '[role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="true"], .select2, .select2-container, .chosen-container, .bootstrap-select, .dropdown-toggle, [class*="dropdown" i], [class*="select" i], [class*="combo" i]';
  function isHiddenSelect(el) {
    if (!isShown(el) || !hasSize(el, 4)) return true;
    var st = getComputedStyle(el);
    return st.opacity === '0' || /select2-hidden-accessible|chosen-select|selectpicker|sr-only|visually-hidden/i.test(el.className || '');
  }
  function clickableOf(w) {
    return w.querySelector('.select2-selection, .chosen-single, .chosen-choices, [role="combobox"], button, .dropdown-toggle, [tabindex]:not([tabindex="-1"])') || w;
  }
  function widgetFor(sel) {
    var near = [];
    var add = function (n) {
      if (!n || !n.parentElement) return;
      Array.prototype.forEach.call(n.parentElement.children, function (c) { if (c !== n) near.push(c); });
    };
    add(sel);
    var par = sel.parentElement;
    if (par && par.querySelectorAll('select').length === 1 && !par.querySelector('input:not([type="hidden"]), textarea')) add(par);
    for (var i = 0; i < near.length; i++) {
      var n = near[i];
      if (/^(SELECT|LABEL|SCRIPT|STYLE)$/.test(n.tagName) || n.querySelector('select, textarea, input:not([type="hidden"]):not([class*="search" i])')) continue;
      if (!isShown(n) || !hasSize(n, 8) || isOurs(n)) continue;
      var w = n.matches(WIDGET_SEL) ? n : n.querySelector(WIDGET_SEL);
      if (w && isShown(w)) return clickableOf(w);
    }
    var up = sel.closest('.bootstrap-select, .chosen-container, .select2-container');
    if (up && isShown(up)) return clickableOf(up);
    return null;
  }
  function widgetShows(w, text) {
    var a = RF.matcher.norm(textOf(w)), b = RF.matcher.norm(text);
    return !!(a && b && (a === b || a.indexOf(b) !== -1));
  }
  // After the real select changed: tell the widget, check it shows the value, else drive the widget.
  async function syncWidget(ref, text) {
    fire(ref.el, 'chosen:updated');
    await sleep(150);
    if (widgetShows(ref.box, text)) return true;
    var ok = await fillCombobox(ref.box, [text]);
    return ok || widgetShows(ref.box, text);
  }

  // ---------- Workday-style "type and press Enter" prompts (Skills, Field of Study…) ----------
  function isPrompt(el, label) {
    if (!el || el.tagName !== 'INPUT') return false;
    if (el.getAttribute('data-uxi-widget-type') === 'selectinput') return true;
    if (el.closest('[data-uxi-widget-type="multiselect"], [data-automation-id="multiSelectContainer"], [data-automation-id*="multiselect" i], [data-automation-id="formField-skills"]')) return true;
    return /^type to add/i.test(label || '') || /^type to add/i.test(el.getAttribute('placeholder') || '');
  }
  function isMultiPrompt(el, label) {
    return !!el.closest('[data-uxi-widget-type="multiselect"], [data-automation-id="multiSelectContainer"], [data-automation-id*="multiselect" i]') || /^type to add/i.test(label || '');
  }
  // What a prompt holds: its pills ("India (+91)"), since the box itself is empty once a pick is made.
  var PILL_SEL = '[data-automation-id="selectedItem"], [data-automation-id="selectedItemList"] > li, ul.pills > li, [class*="pill"]:not(input), [class*="chip"]:not(input)';
  function promptValue(el) {
    var box = el.closest('[data-automation-id="multiSelectContainer"], [data-uxi-widget-type="multiselect"], [data-automation-id^="formField-"]') || el.parentElement;
    if (!box) return '';
    var out = [];
    box.querySelectorAll(PILL_SEL).forEach(function (n) {
      if (n === el || n.contains(el) || !isShown(n)) return;
      var opt = n.querySelector('[data-automation-id="promptOption"]');
      var t = clean((opt && (opt.getAttribute('data-automation-label') || opt.textContent)) || n.textContent);
      if (t && out.indexOf(t) === -1) out.push(t);
    });
    return out.join(', ');
  }
  async function fillPrompt(el, values, multi) {
    var done = [];
    var list = (multi ? values.slice(0, 15) : values.slice(0, 3)).filter(Boolean);
    for (var i = 0; i < list.length; i++) {
      if (!multi && done.length) break; // one pick is enough; later values are fallbacks
      var v = String(list[i]);
      var stale = visibleOptions(null);
      el.scrollIntoView({ block: 'center' });
      el.focus();
      clickLike(el);
      setNative(el, v);
      fire(el, 'input', g.InputEvent || Event, { inputType: 'insertText', data: v });
      fire(el, 'keydown', KeyboardEvent, { key: 'Enter', code: 'Enter', keyCode: 13 });
      fire(el, 'keyup', KeyboardEvent, { key: 'Enter', code: 'Enter', keyCode: 13 });
      var t0 = Date.now(), picked = false;
      while (Date.now() - t0 < 3000 && !picked) {
        await sleep(150);
        var opts = visibleOptions(el).filter(function (o) { return stale.indexOf(o) === -1; });
        if (!opts.length) continue;
        var descs = opts.map(function (o) { return { value: '', text: textOf(o) }; });
        var idx = RF.matcher.matchOption(descs, [v]);
        if (idx !== -1) {
          var had = promptValue(el);
          clickLike(opts[idx]);
          await sleep(350);
          picked = promptValue(el) !== had || !!el.value === false && promptValue(el).indexOf(textOf(opts[idx])) !== -1;
          if (!picked) { // try the checkbox in its row, as a person would
            var row = opts[idx].closest('[role="option"]'), cb = row && row.querySelector('input[type="checkbox"], [role="checkbox"]');
            if (cb) { clickLike(cb); await sleep(350); picked = promptValue(el) !== had; }
          }
        }
        else if (Date.now() - t0 > 1800) break;
      }
      if (picked) done.push(v);
      await sleep(250);
      if (!picked || el.value) { setNative(el, ''); fire(el, 'input'); }
      fire(el, 'keydown', KeyboardEvent, { key: 'Escape', code: 'Escape', keyCode: 27 });
    }
    fire(el, 'blur', FocusEvent, { bubbles: false });
    return done;
  }

  // Returns { descs: [...], els: Map uid -> element(s) }
  function scan() {
    var raw = [];
    collect(document, raw, 0);
    var descs = [], els = {}, seenGroup = {};

    // Pair hidden selects with the box drawn for them; that box is not a separate field.
    var proxyOf = new Map(), proxies = [];
    raw.forEach(function (el) {
      if (el.tagName !== 'SELECT' || el.disabled || isOurs(el) || !isHiddenSelect(el)) return;
      var w = widgetFor(el);
      if (w) { proxyOf.set(el, w); proxies.push(w.closest('.select2-container, .chosen-container, .bootstrap-select') || w); }
    });
    var inProxy = function (el) { for (var i = 0; i < proxies.length; i++) if (proxies[i] === el || proxies[i].contains(el)) return true; return false; };

    raw.forEach(function (el) {
      if (isOurs(el)) return;
      if (proxies.length && el.tagName !== 'SELECT' && inProxy(el)) return;
      var tag = el.tagName, role = (el.getAttribute('role') || '').toLowerCase();
      var type = (el.type || '').toLowerCase();
      if (tag === 'INPUT' && SKIP_TYPES[type]) return;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
      if (tag === 'OPTION') return;

      // Radio groups (native + ARIA)
      if (type === 'radio' || role === 'radio') {
        var container = (el.closest && el.closest('[role="radiogroup"], fieldset')) || (type !== 'radio' || !el.name ? (el.parentElement && el.parentElement.parentElement) : null);
        var gkey = type === 'radio' && el.name ? 'r:' + (el.form ? uid(el.form) : '') + ':' + el.name : container ? 'c:' + uid(container) : null;
        if (!gkey || seenGroup[gkey]) return;
        seenGroup[gkey] = true;
        var members;
        if (type === 'radio' && el.name) members = Array.prototype.filter.call(rootOf(el).querySelectorAll('input[type="radio"]'), function (r) { return r.name === el.name && r.form === el.form; });
        else members = Array.prototype.slice.call(container.querySelectorAll('[role="radio"], input[type="radio"]'));
        members = members.filter(function (m) { return isShown(m) || isShown(m.closest('label') || m.parentElement); });
        if (!members.length) return;
        var box = container || commonAncestor(members) || members[0].parentElement;
        var d = baseDesc(members[0], 'radio');
        d.uid = uid(box);
        d.label = groupLabel(box, members[0]);
        d.options = members.map(function (m) { return { value: m.value || m.getAttribute('data-value') || '', text: optionTextFor(m) }; });
        d.required = members.some(function (m) { return m.required; }) || d.required;
        d.section = sectionHeading(box); d.legend = ''; d.context = nearbyText(box);
        descs.push(d); els[d.uid] = { kind: 'radio', members: members, box: box };
        return;
      }

      // Checkbox (single or group)
      if (type === 'checkbox' || role === 'checkbox') {
        var cname = el.name;
        var cmembers = [];
        if (type === 'checkbox' && cname) {
          var ck = 'cb:' + (el.form ? uid(el.form) : '') + ':' + cname;
          if (seenGroup[ck]) return;
          seenGroup[ck] = true;
          cmembers = Array.prototype.filter.call(rootOf(el).querySelectorAll('input[type="checkbox"]'), function (c) { return c.name === cname && c.form === el.form; });
        } else cmembers = [el];
        cmembers = cmembers.filter(function (m) { return isShown(m) || isShown(m.closest('label') || m.parentElement); });
        if (!cmembers.length) return;
        if (cmembers.length > 1) {
          var cbox = commonAncestor(cmembers);
          var cd = baseDesc(cmembers[0], 'checkboxGroup');
          cd.uid = uid(cbox);
          cd.label = groupLabel(cbox, cmembers[0]);
          cd.options = cmembers.map(function (m) { return { value: m.value || '', text: optionTextFor(m) }; });
          cd.section = sectionHeading(cbox); cd.legend = ''; cd.context = nearbyText(cbox);
          descs.push(cd); els[cd.uid] = { kind: 'checkboxGroup', members: cmembers, box: cbox };
        } else {
          var sd = baseDesc(el, 'checkbox');
          sd.label = findLabel(el) || optionTextFor(el);
          sd.section = sectionHeading(el); sd.legend = ''; sd.context = nearbyText(el);
          descs.push(sd); els[sd.uid] = { kind: 'checkbox', el: el };
        }
        return;
      }

      var kind;
      if (tag === 'SELECT') kind = 'select';
      else if (tag === 'TEXTAREA') kind = 'textarea';
      else if (role === 'combobox' || (tag === 'BUTTON' && el.getAttribute('aria-haspopup') === 'listbox') || (tag === 'INPUT' && el.getAttribute('aria-autocomplete') === 'list')) kind = 'combobox';
      else if (tag === 'INPUT' && type === 'file') kind = 'file';
      else if (tag === 'INPUT') kind = (type === 'date' || type === 'month') ? 'date' : 'text';
      else if (el.isContentEditable) kind = 'textarea';
      else return;

      if (kind === 'combobox' && tag === 'DIV' && el.querySelector('input')) return; // the inner input is handled
      var widget = kind === 'select' ? proxyOf.get(el) : null;
      if (widget) {
        // shown through its widget; nothing more to check
      } else if (kind === 'file') {
        if (!(isShown(el) || isShown(el.parentElement))) return;
      } else if (kind === 'combobox') {
        if (!isShown(el) && !isShown(el.parentElement)) return;
      } else {
        // Workday's date parts are 0x0 inputs (role=spinbutton) behind a visible "MM/YYYY" display
        var hiddenPart = el.getAttribute('role') === 'spinbutton' && /date/i.test((el.getAttribute('data-automation-id') || '') + ' ' + String(el.parentElement && el.parentElement.className || '')) &&
          isShown(el.closest('[data-automation-id*="dateInputWrapper"], [data-automation-id^="formField-"], [class*="date"]') || el.parentElement);
        if (!hiddenPart && (!isShown(el) || !hasSize(el, 4))) return;
        if (getComputedStyle(el).opacity === '0' || el.getAttribute('aria-hidden') === 'true') return;
        if (el.readOnly && kind !== 'date' && !looksLikeDate(el, findLabel(el))) return;
      }
      var dd = baseDesc(el, kind);
      dd.label = findLabel(el) || (widget ? findLabel(widget) : '');
      // Workday date boxes: hidden "current value is MM/YYYY" text labels the group, the box itself says
      // "Month" / "Year", and the field's own caption ("From", "To") is the fieldset legend
      var spinPart = el.getAttribute('role') === 'spinbutton' && /^(month|year|day)$/i.exec(clean(el.getAttribute('aria-label') || ''));
      if (spinPart || /^current value is\b/i.test(dd.label)) {
        var fsx = el.closest('fieldset'), lgx = fsx && fsx.querySelector('legend');
        var cap = lgx ? clean(lgx.textContent).replace(/\*/g, '').trim() : rowDateLabel(el);
        if (cap && !/^current value is\b/i.test(cap)) {
          dd.label = cap;
          if (spinPart) { dd.datePart = spinPart[1].toLowerCase(); dd.partLabel = spinPart[1]; }
        }
      }
      // Workday names its dropdown buttons "Degree Select One Required" / "Degree B.Tech Required": the name is "Degree"
      if (kind === 'combobox' && el.tagName === 'BUTTON') {
        var shownTxt = clean(el.innerText || el.textContent || '');
        dd.label = clean(dd.label.replace(/\b(select one|required)\b/gi, ' ').replace(shownTxt && shownTxt.length > 1 ? shownTxt : '\u0000', ' '));
      }
      if (!dd.required) dd.required = starred(el);
      if (kind === 'text' && el.readOnly) dd.readonlyDate = true;
      if (kind === 'text' && isPrompt(el, dd.label)) { dd.prompt = true; dd.multi = isMultiPrompt(el, dd.label); }
      if (kind === 'text' || kind === 'select' || kind === 'combobox') {
        var part = !dd.datePart && partOf(el, dd.label);
        if (part && dd.label.length <= 8) {
          var gl = dateGroupLabel(el);
          if (gl) { dd.datePart = part; dd.partLabel = dd.label; dd.label = gl; }
        }
        // "End Date Year", "Start date - Month": one box of a split date, labelled on its own
        var pm = !dd.datePart && /^(.{2,60}?)[\s\-–:(]+(day|month|year)\)?$/i.exec(dd.label);
        if (pm && /\bdate\b/i.test(pm[1])) {
          dd.datePart = pm[2].toLowerCase(); dd.partLabel = pm[2]; dd.label = pm[1].trim();
        }
        // labelled only "Start Date", while its id / name says which part it is
        // (id="year-startDate-47", name="startDate[month]", "endDateYear")
        var ip = !dd.datePart && /\b(date|from|to|start|end|since|until|joining|leaving|passing|graduat)/i.test(dd.label) && idPart(el);
        if (ip) { dd.datePart = ip; dd.partLabel = ip; }
        // labelled only "Month" / "Year" / "Day" (its own caption): the date it belongs to is named on its row
        var bare = !dd.datePart && /^(month|year|day|mm|yyyy|yy|dd)$/i.exec(D_clean(dd.label));
        if (bare) {
          var gl2 = rowDateLabel(el);
          if (gl2) { dd.datePart = /^(m|month)/i.test(bare[1]) ? 'month' : /^(y)/i.test(bare[1]) ? 'year' : 'day'; dd.partLabel = dd.label; dd.label = gl2; }
        }
      }
      if (kind === 'file') dd.accept = el.getAttribute('accept') || '';
      if (kind === 'select') {
        dd.options = Array.prototype.map.call(el.options, function (o) { return { value: o.value, text: clean(o.text) }; });
        dd.multiple = !!el.multiple;
      }
      if (kind === 'text' && el.list && el.list.options) {
        dd.options = Array.prototype.map.call(el.list.options, function (o) { return { value: o.value, text: clean(o.label || o.value) }; });
        dd.datalist = true;
      }
      if (kind === 'combobox' && tag === 'BUTTON' && !dd.label) dd.label = clean(el.getAttribute('aria-label'));
      dd.section = sectionHeading(el);
      // Workday marks its job / education blocks itself, whatever the employer calls the heading
      // ("Where have you worked?"): use that so the fields are read as a job or an education entry
      var wdBlock = el.closest('[data-automation-id*="workExperience" i], [data-automation-id*="education" i]');
      var wdMark = wdBlock ? wdBlock.getAttribute('data-automation-id') : (/(^|[-_])(workExperience|education)-\d+/i.exec(el.id || '') || [])[2]; // id="workExperience-58--endDate-..."
      if (wdMark) dd.section = (/education/i.test(wdMark) ? 'Education' : 'Work Experience') + (dd.section ? ' · ' + dd.section : '');
      var fs = el.closest('fieldset');
      dd.legend = fs ? textOf(fs.querySelector('legend')) : '';
      dd.context = nearbyText(el);
      descs.push(dd);
      els[dd.uid] = widget ? { kind: kind, el: el, box: widget } : { kind: kind, el: el };
    });
    // A name for the field that survives the site re-drawing it (React/Workday swap the element on
    // every edit): what it is and where, never its random id. The n-th "City" in "Work Experience 2".
    var count = {};
    descs.forEach(function (d) {
      var base = [d.kind, d.label, d.datePart || '', d.section || '', d.legend || '', d.name.replace(/\d{3,}/g, '#'), d.attrs.replace(/\d{3,}/g, '#')].join('|');
      count[base] = (count[base] || 0) + 1;
      d.sig = location.pathname + '|' + base + '|' + count[base];
    });
    return { descs: descs, els: els };
  }

  // ---------- current values ----------
  function currentValue(ref) {
    if (!ref) return '';
    if (ref.kind === 'radio') {
      var c = ref.members.filter(function (m) { return m.checked || m.getAttribute('aria-checked') === 'true'; })[0];
      return c ? optionTextFor(c) : '';
    }
    if (ref.kind === 'checkboxGroup') return ref.members.filter(function (m) { return m.checked; }).map(optionTextFor).join(', ');
    var el = ref.el;
    if (ref.kind === 'checkbox') return (el.checked || el.getAttribute('aria-checked') === 'true') ? 'Yes' : '';
    if (ref.kind === 'select') {
      var o = el.options[el.selectedIndex];
      if (!o || (!o.value && el.selectedIndex === 0)) return '';
      if (el.selectedIndex === 0 && /^(select|choose|--|please)/i.test(o.text)) return '';
      return clean(o.text);
    }
    if (ref.kind === 'file') return el.files && el.files.length ? el.files[0].name : '';
    if (ref.kind === 'combobox') {
      if (el.tagName === 'BUTTON' || el.tagName === 'DIV') {
        var t = textOf(el);
        return /^(select|choose|search|--)/i.test(t) || !t ? '' : t;
      }
      var single = el.closest('[class*="container"], [class*="Select"], [class*="select"]');
      var sv = single && single.querySelector('[class*="singleValue"], [class*="single-value"], [class*="multiValue"], [class*="multi-value"]');
      if (sv) return textOf(sv);
      return el.value || '';
    }
    if (el.isContentEditable) return clean(el.textContent);
    if (ref.kind === 'text' && isPrompt(el, '')) return el.value || promptValue(el);
    return el.value || '';
  }

  // ---------- filling ----------
  function fire(el, type, Ctor, init) {
    var ev;
    try { ev = new (Ctor || Event)(type, Object.assign({ bubbles: true, cancelable: true, composed: true }, init || {})); }
    catch (e) { ev = document.createEvent('Event'); ev.initEvent(type, true, true); }
    el.dispatchEvent(ev);
  }

  function setNative(el, value) {
    var proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value); else el.value = value;
  }

  function typeInto(el, value) {
    fire(el, 'focus', FocusEvent, { bubbles: false });
    fire(el, 'focusin', FocusEvent);
    if (el.isContentEditable) { el.textContent = value; }
    else setNative(el, value);
    fire(el, 'input', g.InputEvent || Event, { inputType: 'insertText', data: value });
    fire(el, 'change');
    fire(el, 'keyup', KeyboardEvent, { key: 'Unidentified' });
    fire(el, 'blur', FocusEvent, { bubbles: false });
    fire(el, 'focusout', FocusEvent);
  }

  function selectOption(el, idx) {
    el.selectedIndex = idx;
    setNative(el, el.options[idx].value);
    fire(el, 'input');
    fire(el, 'change');
    fire(el, 'blur', FocusEvent, { bubbles: false });
  }

  function clickLike(el) {
    var opts = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
    } catch (e) { /* older engines */ }
    selfClick(el);
  }

  // Resolves once the page has made no DOM changes for quietMs (or after maxMs at the latest).
  // Our own panel and highlights don't count. Used to let a site finish building a block,
  // reloading a State list after Country, or re-rendering a section before we look again.
  function waitQuiet(quietMs, maxMs) {
    return new Promise(function (resolve) {
      var t0 = Date.now(), last = t0;
      var mo = new MutationObserver(function (muts) {
        for (var i = 0; i < muts.length; i++) {
          var m = muts[i], t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
          if (!t || (t.closest && t.closest('#' + HOST_ID))) continue;
          if (m.type === 'attributes' && (m.attributeName === 'data-rf-mark' || (m.attributeName === 'style' && t.hasAttribute('data-rf-mark')))) continue;
          last = Date.now(); return;
        }
      });
      try { mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true }); } catch (e) { resolve(false); return; }
      (function tick() {
        var now = Date.now();
        if (now - last >= quietMs || now - t0 >= maxMs) { mo.disconnect(); resolve(now - t0 < maxMs); }
        else setTimeout(tick, 100);
      })();
    });
  }

  // International phone boxes (intl-tel-input, react-phone-input, react-phone-number-input) keep the
  // dialling country in their own flag picker; typing the number never changes it, so a box that
  // defaults to the US stays "+1". Pick the country there. iso = 'in'. Returns true when it shows it.
  var DIAL_BOX = '.iti, .intl-tel-input, .react-tel-input, .PhoneInput';
  function dialShows(box, iso, code) {
    var dc = box.querySelector('.iti__selected-dial-code, .selected-dial-code');
    if (dc && clean(dc.textContent)) return clean(dc.textContent).replace(/\s/g, '') === code;
    var flag = box.querySelector('.iti__selected-flag .iti__flag, .iti__selected-country .iti__flag, .selected-flag .iti-flag, .selected-flag .flag');
    if (flag) return flag.classList.contains('iti__' + iso) || flag.classList.contains(iso);
    return null; // can't tell
  }
  async function setDialCountry(el, iso, code) {
    var box = el.closest && el.closest(DIAL_BOX);
    if (!box) return false;
    var sel = box.querySelector('select');
    if (sel) { // react-phone-number-input keeps a real (hidden) select
      for (var i = 0; i < sel.options.length; i++) {
        if (String(sel.options[i].value).toLowerCase() === iso) { if (sel.selectedIndex !== i) selectOption(sel, i); return true; }
      }
    }
    if (dialShows(box, iso, code) === true) return true;
    var opener = box.querySelector('.iti__selected-flag, .iti__selected-country, .iti__flag-container button, .selected-flag, .flag-dropdown');
    if (!opener) return false;
    clickLike(opener);
    var t0 = Date.now(), item = null;
    while (!item && Date.now() - t0 < 1500) {
      item = box.querySelector('[data-country-code="' + iso + '"]:not(.iti__preferred)') || box.querySelector('[data-country-code="' + iso + '"]') ||
        document.querySelector('.iti--container [data-country-code="' + iso + '"], .iti__dropdown-content [data-country-code="' + iso + '"]');
      if (!item) await sleep(100);
    }
    if (!item) { fire(document.activeElement || document.body, 'keydown', KeyboardEvent, { key: 'Escape' }); return false; }
    try { item.scrollIntoView({ block: 'nearest' }); } catch (e) { /* ignore */ }
    clickLike(item);
    await sleep(150);
    return dialShows(box, iso, code) !== false;
  }

  // el.click() makes the browser fire a *trusted* change/input on checkboxes and radios; flag it as
  // ours so it is not mistaken for the user's own edit (see watchUser in main.js).
  function selfClick(el) {
    RF._acting = (RF._acting || 0) + 1;
    try { el.click(); } finally { RF._acting--; }
  }
  function setChecked(el, want) {
    var on = el.checked || el.getAttribute('aria-checked') === 'true';
    if (on !== want) {
      selfClick(el);
      // Some custom widgets ignore click on the hidden input — click the label instead.
      var now = el.checked || el.getAttribute('aria-checked') === 'true';
      if (now !== want) { var lab = el.closest('label') || (el.labels && el.labels[0]); if (lab) selfClick(lab); }
    }
    return (el.checked || el.getAttribute('aria-checked') === 'true') === want;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var EMPTY_ROW = /^\s*$|^(no (results?|matches|matching (results|items|options|records)|options|items|data|records|values|suggestions)( were| was)?( found| available)?|nothing (found|to show|matches)|(loading|searching)\b|type (at least|to search)|start typing)/i;
  function visibleOptions(near) {
    var roots = [document];
    var r = near && rootOf(near);
    if (r && r !== document) roots.unshift(r);
    var out = [];
    var lbId = near && (near.getAttribute('aria-controls') || near.getAttribute('aria-owns'));
    if (lbId) {
      var lb = byId(near, lbId);
      if (lb) out = Array.prototype.slice.call(lb.querySelectorAll('[role="option"], [role="gridcell"], li')); // Oracle lists choices as a grid
    }
    if (!out.length) roots.forEach(function (root) {
      Array.prototype.forEach.call(root.querySelectorAll('[role="option"], [role="listbox"] [role="treeitem"], .select2-results__option, .chosen-results li.active-result, [class*="option"][id*="option"], [data-automation-id="promptOption"], .cx-select__list-item'), function (o) { if (out.indexOf(o) === -1) out.push(o); });
    });
    // "No results were found." / "Loading…" rows are messages, not choices (Oracle draws them as list rows);
    // counting them as options stopped the search from trying the other spellings
    out = out.filter(function (o) { return isShown(o) && !isOurs(o) && o.getAttribute('aria-disabled') !== 'true' && !EMPTY_ROW.test(clean(o.textContent || '')); });
    // a row that contains another choice (Workday: menuItem around promptOption): keep only the inner one,
    // clicking the row does nothing there
    return out.filter(function (o) { return !out.some(function (x) { return x !== o && o.contains(x); }); });
  }

  // How many levels up from `el` until an ancestor contains `o` (smaller = closer).
  function proximity(el, o) {
    var a = el, n = 0;
    while (a && n < 60) { if (a.contains(o)) return n; a = a.parentElement || (a.getRootNode && a.getRootNode().host); n++; }
    return 99;
  }

  // Custom dropdown: open, (type to search), pick the best option. Keeps polling because
  // many sites load options asynchronously; options already open before we started (from
  // another widget) are ignored, and lists closest to the field are preferred.
  async function fillCombobox(el, values, numeric) {
    var isInput = el.tagName === 'INPUT';
    var search = values && values.length ? String(values[0]) : '';
    if (search.length > 60) search = '';
    var stale = visibleOptions(null);
    el.scrollIntoView({ block: 'center' });
    clickLike(el);
    var typed = function (txt) {
      setNative(el, txt);
      fire(el, 'input', g.InputEvent || Event, { inputType: 'insertText', data: txt });
    };
    var ownBox = null; // the search box select2 / chosen open for themselves
    var typeOwn = function (txt) { setNative(ownBox, txt); fire(ownBox, 'input', g.InputEvent || Event, { inputType: 'insertText', data: txt }); fire(ownBox, 'keyup', KeyboardEvent, { key: txt.slice(-1) }); };
    if (isInput) { el.focus(); if (search) typed(search); }
    else if (search) {
      // select2 / chosen open a search box of their own; narrow long lists (countries) with it
      await sleep(200);
      var sb = document.activeElement;
      while (sb && sb.shadowRoot && sb.shadowRoot.activeElement) sb = sb.shadowRoot.activeElement;
      if (sb && sb.tagName === 'INPUT' && sb !== el && !isOurs(sb)) { ownBox = sb; typeOwn(search); }
    }
    var t0 = Date.now(), triedArrow = false, triedShort = false, triedAlt = false;
    // other spellings to search for when one finds nothing ("12th", then "Higher Secondary", "High School")
    var alts = (values || []).map(String).filter(function (v, i, a) { return v && v.length <= 60 && v.toLowerCase() !== search.toLowerCase() && a.indexOf(v) === i; }).slice(0, 4);
    var nextAltAt = 2600, altIdx = 0, alt = alts[0] || '';
    while (Date.now() - t0 < 4500 + Math.min(alts.length, 4) * 1500) { // server-backed lists (Oracle cities, pin codes, degrees) answer in 1–3 s
      await sleep(100);
      var all = visibleOptions(el);
      var opts = all.filter(function (o) { return stale.indexOf(o) === -1; });
      if (!opts.length && Date.now() - t0 > 1200) opts = all; // the field's own list may have been open already
      if (opts.length) {
        opts.sort(function (a, b) { return proximity(el, a) - proximity(el, b); });
        var optDescs = opts.map(function (o) { return { value: o.getAttribute('data-value') || '', text: textOf(o) }; });
        var idx = RF.matcher.matchOption(optDescs, values, numeric);
        if (idx !== -1) {
          clickLike(opts[idx]);
          await sleep(150);
          if (isInput) fire(el, 'blur', FocusEvent, { bubbles: false });
          return true;
        }
      }
      var elapsed = Date.now() - t0;
      if (isInput && !triedArrow && elapsed > 700 && !opts.length) { triedArrow = true; fire(el, 'keydown', KeyboardEvent, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 }); }
      if (isInput && !triedShort && elapsed > 1500 && search.length > 4) { triedShort = true; typed(search.split(/[\s,(]/)[0]); }
      // nothing listed fits (a fit returned above): "B.Tech" found nothing, try "Bachelor of Technology", "Bachelor", ...
      if (isInput && altIdx < alts.length && elapsed > nextAltAt) { triedAlt = true; typed(alts[altIdx++]); nextAltAt = elapsed + 1500; }
      // the same in select2's own search box ("B.Tech" finds nothing on Avature, "Bachelor" finds "Bachelor's Degree")
      else if (!isInput && ownBox && ownBox.isConnected && altIdx < alts.length && elapsed > nextAltAt) { triedAlt = true; typeOwn(alts[altIdx++]); nextAltAt = elapsed + 1500; }
    }
    if (isInput) typed('');
    fire(el, 'keydown', KeyboardEvent, { key: 'Escape', code: 'Escape', keyCode: 27 });
    if (!isInput && el.getAttribute('aria-expanded') === 'true') clickLike(el); // close the list again
    return false;
  }

  async function waitForSelectOptions(el, ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < ms) {
      var real = Array.prototype.filter.call(el.options, function (o) { return o.value; }).length;
      if (real > 1) return;
      await sleep(100);
    }
  }

  function dataUrlToFile(f) {
    var parts = String(f.dataUrl).split(',');
    var bin = atob(parts[1]);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], f.name, { type: f.type || 'application/pdf' });
  }

  function attachFile(el, stored) {
    var dt = new DataTransfer();
    dt.items.add(dataUrlToFile(stored));
    el.files = dt.files;
    fire(el, 'input');
    fire(el, 'change');
    return !!(el.files && el.files.length);
  }

  // Snapshot for undo
  function snapshot(ref) {
    if (ref.kind === 'radio' || ref.kind === 'checkboxGroup') return ref.members.map(function (m) { return !!m.checked || m.getAttribute('aria-checked') === 'true'; });
    var el = ref.el;
    if (ref.kind === 'checkbox') return !!el.checked;
    if (ref.kind === 'select') return el.selectedIndex;
    if (ref.kind === 'file') return null;
    if (el.isContentEditable) return el.textContent;
    return el.value;
  }
  function restore(ref, snap) {
    try {
      if (ref.kind === 'radio') {
        var any = snap.indexOf(true);
        if (any !== -1) setChecked(ref.members[any], true);
        else ref.members.forEach(function (m) { if (m.checked && m.type === 'radio') { m.checked = false; fire(m, 'change'); } });
        return true;
      }
      if (ref.kind === 'checkboxGroup') { ref.members.forEach(function (m, i) { setChecked(m, snap[i]); }); return true; }
      if (ref.kind === 'checkbox') { setChecked(ref.el, snap); return true; }
      if (ref.kind === 'select') { selectOption(ref.el, Math.max(0, snap)); if (ref.box) fire(ref.el, 'chosen:updated'); return true; }
      if (ref.kind === 'file') { ref.el.value = ''; fire(ref.el, 'change'); return true; }
      if (ref.kind === 'combobox') { if (ref.el.tagName === 'INPUT') typeInto(ref.el, ''); return ref.el.tagName === 'INPUT'; }
      typeInto(ref.el, snap || '');
      return true;
    } catch (e) { return false; }
  }

  // ---------- highlight ----------
  var COLORS = { profile: '#16a34a', saved: '#0891b2', ai: '#7c3aed', resume: '#16a34a', manual: '#f59e0b' };
  function targetOf(ref) {
    if (ref.box) return ref.box;
    var el = ref.el;
    if (!el) return null;
    if ((ref.kind === 'checkbox' || ref.kind === 'file') && !hasSize(el, 6)) return el.closest('label') || el.parentElement;
    return el;
  }
  function highlight(ref, source) {
    var t = targetOf(ref);
    if (!t || !t.style) return;
    if (t.__rfPrevOutline === undefined) t.__rfPrevOutline = [t.style.outline, t.style.outlineOffset];
    t.style.setProperty('outline', '2px solid ' + (COLORS[source] || '#16a34a'), 'important');
    t.style.setProperty('outline-offset', '2px', 'important');
    t.setAttribute('data-rf-mark', source);
  }
  function unhighlight(ref) {
    var t = targetOf(ref);
    if (!t || t.__rfPrevOutline === undefined) return;
    t.style.outline = t.__rfPrevOutline[0];
    t.style.outlineOffset = t.__rfPrevOutline[1];
    delete t.__rfPrevOutline;
    t.removeAttribute('data-rf-mark');
  }
  function unhighlightAll() {
    var all = [];
    collectMarked(document, all);
    all.forEach(function (t) {
      if (t.__rfPrevOutline !== undefined) { t.style.outline = t.__rfPrevOutline[0]; t.style.outlineOffset = t.__rfPrevOutline[1]; delete t.__rfPrevOutline; }
      t.removeAttribute('data-rf-mark');
    });
  }
  function collectMarked(root, out) {
    root.querySelectorAll('[data-rf-mark]').forEach(function (n) { out.push(n); });
    root.querySelectorAll('*').forEach(function (n) { if (n.shadowRoot && n.id !== HOST_ID) collectMarked(n.shadowRoot, out); });
  }

  function focusField(ref) {
    var t = targetOf(ref) || (ref.members && ref.members[0]);
    if (!t) return;
    t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    var f = ref.el || (ref.members && ref.members[0]);
    setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 350);
  }

  RF.dom = {
    HOST_ID: HOST_ID, scan: scan, currentValue: currentValue, typeInto: typeInto, selectOption: selectOption,
    setChecked: setChecked, fillCombobox: fillCombobox, waitForSelectOptions: waitForSelectOptions, attachFile: attachFile,
    snapshot: snapshot, restore: restore, highlight: highlight, unhighlight: unhighlight, unhighlightAll: unhighlightAll,
    focusField: focusField, optionTextFor: optionTextFor, sleep: sleep, clean: clean,
    syncWidget: syncWidget, fillPrompt: fillPrompt, sectionHeading: sectionHeading, isShown: isShown,
    waitQuiet: waitQuiet, setDialCountry: setDialCountry, widgetShows: widgetShows, isPrompt: isPrompt, clearField: clearField
  };
})(globalThis);
