// ResumeFlow Content Script

(function() {
  'use strict';

  if (window.__resumeflowInjected) return;
  window.__resumeflowInjected = true;

  chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
    handleMessage(message)
      .then(function(result) { sendResponse(result); })
      .catch(function(err) {
        console.error('[ResumeFlow]', message.type, err.message);
        sendResponse({ success: false, error: err.message });
      });
    return true;
  });

  async function handleMessage(message) {
    switch (message.type) {
      case 'SCAN_AND_FILL': return await scanAndFill();
      case 'SCAN_ONLY':     return scanFields();
      case 'CLEAR_FILLS':   clearAllFills(); return { success: true };
      case 'PING':          return { success: true };
      default: throw new Error('Unknown: ' + message.type);
    }
  }

  // ── Main fill flow ────────────────────────────────────────────────────────

  async function scanAndFill() {
    showToast('🔍 Scanning form fields...', 'info');
    var fields = scanFields();

    console.log('[ResumeFlow] Scanned fields:', JSON.stringify(fields.map(function(f) {
      return { id: f.fieldId, label: f.label, name: f.name, type: f.type, ph: f.placeholder };
    }), null, 2));

    if (!fields || fields.length === 0) {
      showToast('No fillable fields found on this page.', 'warning');
      return { success: false, fieldCount: 0 };
    }

    showToast('Found ' + fields.length + ' fields. Asking AI...', 'info');

    var bgResponse = await sendToBackground({ type: 'AI_MAP_FIELDS', fields: fields });
    var mapping = bgResponse;

    if (!mapping || !Array.isArray(mapping.mappings)) {
      showToast('❌ AI did not return a valid mapping.', 'error');
      return { success: false, error: 'Invalid AI response' };
    }

    console.log('[ResumeFlow] AI mappings:', JSON.stringify(mapping.mappings, null, 2));

    var filled = 0;
    var confirmNeeded = [];

    for (var i = 0; i < mapping.mappings.length; i++) {
      var map = mapping.mappings[i];
      if (map.value === undefined || map.value === null || map.value === '') continue;
      var fieldEl = findFieldById(map.fieldId);
      if (!fieldEl) continue;

      if (map.needsConfirmation || map.confidence === 'low') {
        confirmNeeded.push({ el: fieldEl, map: map });
      } else {
        var ok = fillField(fieldEl, String(map.value));
        if (ok) { filled++; highlightField(fieldEl, 'filled'); }
      }
    }

    var unmappedIds = Array.isArray(mapping.unmapped) ? mapping.unmapped : [];
    for (var j = 0; j < unmappedIds.length; j++) {
      var el = findFieldById(unmappedIds[j]);
      if (el) highlightField(el, 'manual');
    }

    if (confirmNeeded.length > 0) showConfirmationPanel(confirmNeeded);

    var summary = '✅ Filled ' + filled + ' field' + (filled !== 1 ? 's' : '');
    if (confirmNeeded.length > 0) summary += ', ' + confirmNeeded.length + ' need confirmation';
    if (unmappedIds.length > 0)   summary += ', ' + unmappedIds.length + ' need manual input';
    showToast(summary, 'success');

    return { success: true, filled: filled, confirmNeeded: confirmNeeded.length, unmapped: unmappedIds.length, total: fields.length };
  }

  // ── Field scanning ────────────────────────────────────────────────────────

  function scanFields() {
    var results = [];
    var seen = {};
    var idx = 0;

    var selector = [
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]):not([type="image"]):not([type="file"])',
      'textarea',
      'select'
    ].join(',');

    var elements = document.querySelectorAll(selector);

    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      if (!isVisible(el)) continue;
      if (el.disabled) continue;
      // Allow readonly selects, skip readonly inputs
      if (el.readOnly && el.tagName === 'INPUT') continue;
      if (el.readOnly && el.tagName === 'TEXTAREA') continue;

      var cls = (el.className || '').toString().toLowerCase();
      var eid = (el.id || '').toLowerCase();
      if (cls.indexOf('captcha') !== -1 || eid.indexOf('captcha') !== -1) continue;

      // Skip obvious Salesforce lookup trigger spans (very narrow, no name/id)
      // But DON'T skip based on width alone — we were too aggressive before
      var elName = (el.name || '').toLowerCase();
      var elId   = (el.id   || '').toLowerCase();
      // Salesforce lookup triggers have classes like 'lookupInput' or 'slds-lookup__search-input'
      if (cls.indexOf('lookup') !== -1 && !elName && !elId) continue;

      var rfId = el.id || el.name || ('rf_' + idx);
      if (seen[rfId]) { rfId = rfId + '_' + idx; }
      seen[rfId] = true;
      el.setAttribute('data-rf-id', rfId);
      idx++;

      var desc = buildDescriptor(el, rfId, idx - 1);
      if (desc) results.push(desc);
    }
    return results;
  }

  function buildDescriptor(el, rfId, posIndex) {
    var type = (el.type || el.tagName).toLowerCase();
    var label = findLabel(el);
    var options = null;

    if (el.tagName === 'SELECT') {
      options = [];
      for (var i = 0; i < el.options.length; i++) {
        var opt = el.options[i];
        if (opt.value) options.push({ value: opt.value, text: opt.text.trim() });
      }
    }

    return {
      fieldId:       rfId,
      position:      posIndex,
      type:          type,
      tagName:       el.tagName,
      label:         label,
      placeholder:   el.placeholder || '',
      name:          el.name  || '',
      id:            el.id    || '',
      autocomplete:  el.getAttribute('autocomplete') || '',
      required:      !!el.required,
      options:       options,
      nearbyText:    getNearbyText(el),
      sectionHeading: getSectionHeading(el)
    };
  }

  // ── Label detection — searches up to 10 DOM levels ────────────────────────

  function findLabel(el) {
    // 1. for= on label
    if (el.id) {
      var lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
      if (lbl) return cleanText(lbl.textContent);
    }
    // 2. aria-label
    var aria = el.getAttribute('aria-label');
    if (aria && aria.trim()) return aria.trim();
    // 3. aria-labelledby
    var labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      var parts = labelledBy.split(/\s+/).map(function(id) {
        var e = document.getElementById(id);
        return e ? cleanText(e.textContent) : '';
      }).filter(Boolean);
      if (parts.length) return parts.join(' ');
    }
    // 4. Walk UP the DOM (up to 10 levels)
    var node = el.parentElement;
    for (var level = 0; level < 10 && node && node !== document.body; level++) {
      // a. wrapping label
      if (node.tagName === 'LABEL') return cleanText(node.textContent);

      // b. label child of this container (not containing the input)
      var labelEls = node.querySelectorAll('label, [class*="label"], [class*="Label"]');
      for (var li = 0; li < labelEls.length; li++) {
        if (!labelEls[li].contains(el)) {
          var t = cleanText(labelEls[li].textContent);
          if (t && t.length > 0 && t.length < 100) return t;
        }
      }

      // c. previous sibling of this container that looks like a label
      var sib = node.previousElementSibling;
      if (sib && !sib.contains(el) && !sib.querySelector('input,select,textarea')) {
        var sibText = cleanText(sib.textContent);
        if (sibText && sibText.length > 0 && sibText.length < 80) return sibText;
      }

      node = node.parentElement;
    }

    // 5. fallback
    return el.placeholder || el.name || el.id || '';
  }

  function getNearbyText(el) {
    // Walk up to find a meaningful container, get its text
    var node = el.parentElement;
    for (var i = 0; i < 6 && node && node !== document.body; i++) {
      var t = cleanText(node.textContent);
      if (t && t.length > 5 && t.length < 400) return t.slice(0, 200);
      node = node.parentElement;
    }
    return '';
  }

  function getSectionHeading(el) {
    var node = el.parentElement;
    for (var i = 0; i < 15 && node && node !== document.body; i++) {
      var headings = node.querySelectorAll('h1,h2,h3,h4,h5,legend,[class*="section-title"],[class*="section-header"],[class*="heading"],[class*="sectionHeading"]');
      if (headings.length > 0) {
        return cleanText(headings[headings.length - 1].textContent).slice(0, 80);
      }
      node = node.parentElement;
    }
    return '';
  }

  function cleanText(str) {
    if (!str) return '';
    return str.replace(/\*/g, '').replace(/\(required\)/gi, '').replace(/\s+/g, ' ').trim();
  }

  function findFieldById(rfId) {
    return document.querySelector('[data-rf-id="' + rfId + '"]');
  }

  // ── Field filling ─────────────────────────────────────────────────────────

  function fillField(el, value) {
    try {
      var tag  = el.tagName.toLowerCase();
      var type = (el.type || '').toLowerCase();
      if (tag === 'select')         return fillSelect(el, value);
      if (type === 'checkbox')      return fillCheckbox(el, value);
      if (type === 'radio')         return fillRadio(el, value);
      return fillInput(el, value);
    } catch (err) {
      console.warn('[ResumeFlow] Fill error:', err.message);
      return false;
    }
  }

  function fillInput(el, value) {
    var proto = el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input',  { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    return true;
  }

  function fillSelect(el, value) {
    var val = value.toLowerCase().trim();
    for (var pass = 0; pass < 3; pass++) {
      for (var i = 0; i < el.options.length; i++) {
        var o = el.options[i];
        var v = o.value.toLowerCase().trim();
        var t = o.text.toLowerCase().trim();
        var match = false;
        if (pass === 0) match = (v === val || t === val);
        if (pass === 1) match = (v.indexOf(val) !== -1 || t.indexOf(val) !== -1);
        if (pass === 2) match = (val.indexOf(v) !== -1 && v.length > 1);
        if (match) {
          el.value = o.value;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return true;
        }
      }
    }
    return false;
  }

  function fillCheckbox(el, value) {
    el.checked = (value === true || value === 'true' || value === '1' || value === 'yes');
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }

  function fillRadio(el, value) {
    if (!el.name) return false;
    var radios = document.querySelectorAll('input[type="radio"][name="' + el.name + '"]');
    var val = value.toLowerCase().trim();
    for (var i = 0; i < radios.length; i++) {
      var r = radios[i];
      var lbl = findLabel(r).toLowerCase();
      if (r.value.toLowerCase() === val || lbl === val || lbl.indexOf(val) !== -1) {
        r.checked = true;
        r.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  // ── Highlights ────────────────────────────────────────────────────────────

  function highlightField(el, type) {
    el.removeAttribute('data-rf-highlight');
    void el.offsetWidth;
    el.setAttribute('data-rf-highlight', type);
    function remove() {
      el.removeAttribute('data-rf-highlight');
      el.removeEventListener('focus', remove);
      el.removeEventListener('input', remove);
    }
    el.addEventListener('focus', remove);
    el.addEventListener('input', remove);
  }

  function clearAllFills() {
    document.querySelectorAll('[data-rf-highlight]').forEach(function(el) { el.removeAttribute('data-rf-highlight'); });
    document.querySelectorAll('.rf-toast, .rf-confirmation-panel').forEach(function(el) { el.remove(); });
  }

  // ── Confirmation panel ────────────────────────────────────────────────────

  function showConfirmationPanel(items) {
    var existing = document.querySelector('.rf-confirmation-panel');
    if (existing) existing.remove();
    var panel = document.createElement('div');
    panel.className = 'rf-confirmation-panel';
    var listHTML = '';
    for (var i = 0; i < items.length; i++) {
      var map = items[i].map;
      var el  = items[i].el;
      var isSelect = el.tagName === 'SELECT';
      var inputHTML = '';
      if (isSelect) {
        var optsHTML = '';
        for (var j = 0; j < el.options.length; j++) {
          var opt = el.options[j];
          optsHTML += '<option value="' + escHtml(opt.value) + '"' + (opt.value === map.value ? ' selected' : '') + '>' + escHtml(opt.text) + '</option>';
        }
        inputHTML = '<select class="rf-confirm-input" data-idx="' + i + '">' + optsHTML + '</select>';
      } else {
        inputHTML = '<input class="rf-confirm-input" type="text" data-idx="' + i + '" value="' + escHtml(map.value || '') + '">';
      }
      listHTML += '<div class="rf-confirm-item">' +
        '<div class="rf-confirm-label">' + escHtml(map.fieldId) + ' — ' + escHtml(map.reason || '') + '</div>' +
        inputHTML +
        '<label class="rf-confirm-check"><input type="checkbox" class="rf-confirm-cb" data-idx="' + i + '" checked> Apply</label>' +
        '</div>';
    }
    panel.innerHTML =
      '<div class="rf-panel-header"><span>⚡ ResumeFlow — Confirm</span><button id="rf-close">✕</button></div>' +
      '<div class="rf-panel-body">' + listHTML + '</div>' +
      '<div class="rf-panel-footer"><button class="rf-btn-secondary" id="rf-skip">Skip</button><button class="rf-btn-primary" id="rf-apply">Apply All</button></div>';
    document.body.appendChild(panel);
    panel.querySelector('#rf-close').onclick = function() { panel.remove(); };
    panel.querySelector('#rf-skip').onclick  = function() { panel.remove(); };
    panel.querySelector('#rf-apply').onclick = function() {
      for (var i = 0; i < items.length; i++) {
        var cb  = panel.querySelector('.rf-confirm-cb[data-idx="' + i + '"]');
        var inp = panel.querySelector('.rf-confirm-input[data-idx="' + i + '"]');
        if (cb && cb.checked && inp) { if (fillField(items[i].el, inp.value)) highlightField(items[i].el, 'filled'); }
      }
      panel.remove();
      showToast('✅ Applied confirmed values!', 'success');
    };
    if (items[0]) items[0].el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  // ── Toast ─────────────────────────────────────────────────────────────────

  function showToast(message, type) {
    document.querySelectorAll('.rf-toast').forEach(function(t) { t.remove(); });
    var icons = { info: '💡', success: '✅', error: '❌', warning: '⚠️' };
    var toast = document.createElement('div');
    toast.className = 'rf-toast rf-toast-' + (type || 'info');
    toast.innerHTML = '<span class="rf-toast-icon">' + (icons[type] || '💡') + '</span><span class="rf-toast-msg">' + escHtml(message) + '</span>';
    document.body.appendChild(toast);
    requestAnimationFrame(function() { toast.classList.add('rf-toast-visible'); });
    var dur = type === 'error' ? 6000 : type === 'success' ? 4000 : 2500;
    setTimeout(function() {
      toast.classList.remove('rf-toast-visible');
      setTimeout(function() { if (toast.parentNode) toast.remove(); }, 400);
    }, dur);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  function isVisible(el) {
    var style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 2 && rect.height > 2;
  }

  function sendToBackground(message) {
    return new Promise(function(resolve, reject) {
      chrome.runtime.sendMessage(message, function(response) {
        if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
        if (!response) { reject(new Error('No response from background')); return; }
        if (response.success === false) { reject(new Error(response.error || 'Background error')); return; }
        resolve(response.data !== undefined ? response.data : response);
      });
    });
  }

  function escHtml(str) {
    if (!str && str !== 0) return '';
    return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  }

})();
