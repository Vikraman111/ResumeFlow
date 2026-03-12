// ResumeFlow Background Script — Firefox MV2
// All tab operations happen here so paths resolve from extension root

const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';

// Working models as of 2025 — llama-3.3-70b-versatile was renamed/removed
// Use llama3-70b-8192 (stable) with mixtral as fallback
// Models ordered by: reliability > speed > token limits
// llama-3.1-8b-instant: 20K TPM free, fast, good for form filling
// llama3-8b-8192: 6K TPM fallback
const GROQ_MODELS = [
  'llama-3.1-8b-instant',
  'llama3-8b-8192',
  'llama3-70b-8192'
];

chrome.commands.onCommand.addListener(function(command) {
  if (command === 'fill-form') {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (tabs && tabs[0]) injectAndFill(tabs[0].id);
    });
  }
});

chrome.runtime.onMessage.addListener(function(message, sender, sendResponse) {
  handleMessage(message, sender)
    .then(function(result) { sendResponse({ success: true, data: result }); })
    .catch(function(err) {
      console.error('[ResumeFlow BG]', message.type, err.message);
      sendResponse({ success: false, error: err.message || String(err) });
    });
  return true; // Keep channel open for async
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'FILL_FORM':     return await fillFormOnTab(message.tabId);
    case 'AI_MAP_FIELDS': return await mapFieldsWithAI(message.fields);
    case 'SCAN_FIELDS':   return await scanFieldsOnTab(message.tabId);
    case 'CLEAR_FILLS':   return await clearFillsOnTab(message.tabId);
    case 'GET_RESUME':    return await getResumeData();
    case 'SAVE_RESUME':   return await saveResumeData(message.data);
    case 'GET_SETTINGS':  return await getSettings();
    case 'SAVE_SETTINGS': return await saveSettings(message.settings);
    case 'TEST_API_KEY':  return await testApiKey(message.apiKey);
    default: throw new Error('Unknown message type: ' + message.type);
  }
}

// ── Injection helpers ──────────────────────────────────────────────────────────
// IMPORTANT: paths here resolve from the extension root (correct)
// If done from popup.js, paths resolve from popup/ folder (broken)

function injectContentScript(tabId) {
  return new Promise(function(resolve) {
    chrome.tabs.executeScript(tabId, { file: 'content/content.js', runAt: 'document_idle' }, function() {
      var err = chrome.runtime.lastError;
      if (err) console.warn('[ResumeFlow] JS inject:', err.message);
      // Always inject CSS regardless
      chrome.tabs.insertCSS(tabId, { file: 'content/content.css' }, function() {
        var cssErr = chrome.runtime.lastError;
        if (cssErr) console.warn('[ResumeFlow] CSS inject:', cssErr.message);
        resolve();
      });
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise(function(resolve, reject) {
    chrome.tabs.sendMessage(tabId, message, function(response) {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
      } else {
        resolve(response);
      }
    });
  });
}

function delay(ms) {
  return new Promise(function(r) { setTimeout(r, ms); });
}

// ── Tab operations ─────────────────────────────────────────────────────────────

async function fillFormOnTab(tabId) {
  await injectContentScript(tabId);
  await delay(300);
  try {
    return await sendToTab(tabId, { type: 'SCAN_AND_FILL' });
  } catch (err) {
    throw new Error('Could not communicate with page: ' + err.message + '. Try refreshing the page.');
  }
}

async function scanFieldsOnTab(tabId) {
  await injectContentScript(tabId);
  await delay(200);
  try {
    var fields = await sendToTab(tabId, { type: 'SCAN_ONLY' });
    return { count: Array.isArray(fields) ? fields.length : 0, fields: fields };
  } catch (err) {
    return { count: 0, fields: [] };
  }
}

async function clearFillsOnTab(tabId) {
  try {
    await sendToTab(tabId, { type: 'CLEAR_FILLS' });
  } catch (err) { /* ignore */ }
  return { cleared: true };
}

async function injectAndFill(tabId) {
  try {
    await injectContentScript(tabId);
    await delay(300);
    sendToTab(tabId, { type: 'SCAN_AND_FILL' }).catch(function(e) {
      console.warn('[ResumeFlow] shortcut fill:', e.message);
    });
  } catch (err) {
    console.error('[ResumeFlow] injectAndFill error:', err.message);
  }
}

// ── AI mapping ─────────────────────────────────────────────────────────────────

async function mapFieldsWithAI(fields) {
  var settings = await getSettings();
  if (!settings.groqApiKey) {
    throw new Error('No Groq API key set. Open Settings and add your API key from console.groq.com (it\'s free).');
  }
  var resumeData = await getResumeData();
  var prompt = buildAIPrompt(fields, resumeData);

  // Pre-map address fields deterministically before calling AI
  // This avoids AI confusion on Salesforce/CRM compound address layouts
  var resumeForAddr = await getResumeData();
  var preMap = buildAddressPreMap(fields, resumeForAddr);

  // Try models in order until one works
  var lastError = null;
  for (var i = 0; i < GROQ_MODELS.length; i++) {
    try {
      var result = await callGroq(settings.groqApiKey, GROQ_MODELS[i], prompt);
      // Merge pre-mapped address fields — override AI with deterministic values
      if (preMap && Object.keys(preMap).length > 0) {
        var preMappedIds = Object.keys(preMap);
        // Remove any AI mappings for these fields first
        result.mappings = result.mappings.filter(function(m) { return preMappedIds.indexOf(m.fieldId) === -1; });
        // Add deterministic mappings
        preMappedIds.forEach(function(fid) {
          result.mappings.push({ fieldId: fid, value: preMap[fid], confidence: 'high', needsConfirmation: false, reason: 'direct address match' });
        });
        // Remove from unmapped
        result.unmapped = (result.unmapped || []).filter(function(id) { return preMappedIds.indexOf(id) === -1; });
      }
      // === Post-process: Filter out 'unmapped' values for user-facing fields ===
      result.mappings = result.mappings.map(function(m) {
        // Only allow 'unmapped' PLACEHOLDER text for fields that don't need user data
        var reason = (m.reason || '').toLowerCase();
        var isAadhar = reason.includes('aadhar');
        var isFileUpload = reason.includes('file upload') || reason.includes('file');
        var isCaptcha = reason.includes('captcha');
        
        // For all other fields: if value is 'unmapped', clear it to leave blank
        if (m.value === 'unmapped' && !isAadhar && !isFileUpload && !isCaptcha) {
          m.value = '';
        }
        
        // Ensure empty strings are treated as unmapped
        if (!m.value || m.value.trim() === '' || m.value === 'unmapped') {
          m.value = '';
        }
        
        return m;
      });
      
      // Remove empty mappings
      result.mappings = result.mappings.filter(function(m) {
        return m.value && m.value.trim() !== '';
      });
      
      return result;
    } catch (err) {
      console.warn('[ResumeFlow] Model', GROQ_MODELS[i], 'failed:', err.message);
      lastError = err;
      // If it's an auth error, don't try other models
      if (err.message && (err.message.includes('401') || err.message.includes('Invalid API'))) {
        throw new Error('Invalid Groq API key. Please check your key in Settings.');
      }
    }
  }
  throw lastError || new Error('All Groq models failed');
}

async function callGroq(apiKey, model, prompt) {
  // NOTE: No response_format — many Groq models reject it and return validation errors.
  // Instead we instruct via the prompt and parse manually with a robust extractor.
  var response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Authorization': 'Bearer ' + apiKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: model,
      messages: [
        {
          role: 'system',
          content: 'You are an expert at filling Indian job and internship application forms. You MUST respond with ONLY a raw JSON object — absolutely no markdown, no backticks, no code fences, no explanation text before or after. Start your response with { and end with }.'
        },
        { role: 'user', content: prompt }
      ],
      temperature: 0.1,
      max_tokens: 3000
    })
  });

  if (!response.ok) {
    var errBody = {};
    try { errBody = await response.json(); } catch(e) {}
    var errMsg = (errBody.error && errBody.error.message) || ('HTTP ' + response.status);
    throw new Error('Groq API error: ' + errMsg);
  }

  var data = await response.json();
  var raw = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!raw) throw new Error('Empty response from Groq');

  // Robust JSON extraction: strip markdown fences, find first { ... } block
  var cleaned = raw.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  // Find outermost JSON object
  var start = cleaned.indexOf('{');
  var end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON object found in AI response');
  cleaned = cleaned.slice(start, end + 1);

  var parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch(e) {
    console.error('[ResumeFlow] JSON parse failed. Raw:', cleaned.slice(0, 500));
    throw new Error('AI returned malformed JSON — retrying with next model');
  }

  if (!parsed.mappings || !Array.isArray(parsed.mappings)) {
    throw new Error('AI response missing mappings array');
  }
  // Normalise: AI sometimes returns "id" instead of "fieldId"
  parsed.mappings = parsed.mappings.map(function(m) {
    if (m.id && !m.fieldId) m.fieldId = m.id;
    return m;
  });
  return parsed;
}

function stripEmpty(obj) {
  // Remove keys with empty/null/undefined values so AI never fills from blank data
  if (!obj || typeof obj !== 'object') return obj;
  var out = {};
  Object.keys(obj).forEach(function(k) {
    var v = obj[k];
    if (v === null || v === undefined) return;
    if (typeof v === 'string' && v.trim() === '') return;
    if (Array.isArray(v) && v.length === 0) return;
    out[k] = v;
  });
  return out;
}

function buildAIPrompt(fields, resumeData) {
  var r = resumeData || {};
  var p = r.personal || {};

  // Build slim resume — ONLY include fields that actually have values
  // This prevents AI from hallucinating values for empty fields
  var raw = {
    firstName:   p.firstName,
    lastName:    p.lastName,
    email:       p.email,
    phone:       p.phone,
    altPhone:    p.altPhone,
    address:     p.address,
    city:        p.city,
    state:       p.state,
    pinCode:     p.pinCode,
    country:     p.country,
    linkedIn:    p.linkedIn,
    github:      p.github,
    website:     p.website,
    summary:     p.summary ? p.summary.slice(0, 200) : undefined,
    gender:      p.gender,
    dob:         p.dateOfBirth,
    marital:     p.maritalStatus,
    // Only include CTC if actually set by user
    ctcCurrent:  r.ctcCurrent  || undefined,
    ctcExpected: r.ctcExpected || undefined,
    noticePeriod: r.noticePeriod,
    totalExp:    r.totalExperience,
    fresher:     r.fresher,
    ssc:         r.sscPercentage  || undefined,
    hsc:         r.hscPercentage  || undefined,
    ug:          r.ugPercentage   || undefined,
    pg:          r.pgPercentage   || undefined,
    category:    r.category,
    pwd:         r.differentlyAbled,
    workAuth:    r.workAuthorization,
    skills:      r.skills && r.skills.length ? r.skills.slice(0, 15).join(', ') : undefined,
    langs:       r.languages && r.languages.length ? r.languages.join(', ') : undefined,
    certs:       r.certifications && r.certifications.length ? r.certifications.slice(0,5).join(', ') : undefined,
    exp: r.experience && r.experience.length ? r.experience.slice(0,3).map(function(e) {
      return stripEmpty({ co: e.company, title: e.title, loc: e.location, from: e.startDate, to: e.current ? 'present' : e.endDate, desc: e.description ? e.description.slice(0,100) : undefined });
    }) : undefined,
    edu: r.education && r.education.length ? r.education.slice(0,3).map(function(e) {
      return stripEmpty({ school: e.school, deg: e.degree, field: e.field, pct: e.percentage || e.gpa, year: e.endDate });
    }) : undefined
  };

  var slim = stripEmpty(raw);

  // Slim fields for prompt
  var slimFields = fields.map(function(f) {
    var sf = { id: f.fieldId, pos: f.position, label: f.label };
    if (f.name)        sf.name = f.name;
    if (f.type && f.type !== 'text') sf.type = f.type;
    if (f.placeholder) sf.ph = f.placeholder;
    if (f.options && f.options.length) sf.opts = f.options.slice(0,20).map(function(o){ return o.value+'|'+o.text; });
    // Always include context for address-type sections
    var sec = (f.sectionHeading || '').toLowerCase();
    var lbl = (f.label || '').toLowerCase();
    var isAddressField = sec.indexOf('address') !== -1 || lbl.indexOf('street') !== -1 || lbl.indexOf('city') !== -1 || lbl.indexOf('state') !== -1 || lbl.indexOf('zip') !== -1 || lbl.indexOf('postal') !== -1 || lbl.indexOf('country') !== -1 || lbl.indexOf('pin') !== -1;
    if (isAddressField || !f.label || f.label.length < 3) {
      sf.ctx = (f.nearbyText || '').slice(0, 100);
      sf.sec = f.sectionHeading || '';
    }
    return sf;
  });

  return [
    'Fill this job application form. Output ONLY raw JSON — start with { end with }. No markdown, no explanation.',
    '',
    'RESUME (only fill fields that have data here — never invent or guess missing values):',
    JSON.stringify(slim),
    '',
    'FIELDS:',
    JSON.stringify(slimFields),
    '',
    'STRICT RULES:',
    '1. ONLY fill a field if resume has REAL DATA. Missing data = empty field, NEVER "unmapped".',
    '2. ADDRESS FIELDS (CRITICAL — must be EXACT):',
    '   - STREET: street address ONLY (e.g. "123 Main St"). NO city, state, zip.',
    '   - CITY: city name ONLY (e.g. "Chennai"). NO zip, state, country.',
    '   - STATE: state/province name ONLY (e.g. "Tamil Nadu"). NO country, city.',
    '   - ZIP/PIN/POSTAL: postal code ONLY (e.g. "600089"). NO state, city.',
    '   - COUNTRY: country name ONLY (e.g. "India"). NO URL, phone, email.',
    '3. SKILLS: comma-separated list (e.g. "Java, Python, React"). Only if resume has skills.',
    '4. NAME: "First Name"→firstName only. "Last Name"→lastName only. Never swap.',
    '5. EMAIL: email address format only. Never name/URL/phone in email field.',
    '6. PHONE: digits/format only. Never address/email in phone field.',
    '7. UNMAPPED: Aadhar, file uploads, captcha → unmapped. Everything else → leave EMPTY if no data.',
    '8. Never invent, guess, or combine values from different fields.',
    '9. If ANY address part missing from resume, leave that field EMPTY.',
    '',
    'OUTPUT: {"mappings":[{"fieldId":"ID","value":"VALUE","confidence":"high","needsConfirmation":false,"reason":"desc"}],"unmapped":["ID"]}'
  ].join('\n');
}

// ── Deterministic field matching (production-ready) ─────────────────────────────
// Robustly matches fields to resume data using comprehensive pattern matching.
// Returns { fieldId: value } for all matched fields.
// This runs BEFORE AI to ensure critical fields (address, skills) are filled correctly.

function buildAddressPreMap(fields, resumeData) {
  if (!resumeData || !resumeData.personal) return {};
  
  var p = resumeData.personal || {};
  var preMap = {};
  var matchedFields = {}; // Track matched fieldIds to avoid duplicates

  // === HELPER: Normalize field attributes for matching ===
  function normalizeAttr(str) {
    return (str || '').toLowerCase().replace(/[^a-z0-9]/g, '').trim();
  }

  function containsWord(text, pattern) {
    // Match word pattern (word boundary aware, with regex escaping)
    var escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    var regex = new RegExp('(^|\\W)' + escaped + '(\\W|$)', 'i');
    return regex.test(text);
  }

  // === FIELD MATCHERS: Each returns the value or null ===
  
  function matchStreet(f) {
    var all = (f.label || '') + ' ' + (f.name || '') + ' ' + (f.id || '') + ' ' + (f.placeholder || '');
    
    // Match "Street", "Address", "Address Line 1", "Street Address" BUT NOT "City" or "Zip"
    if ((containsWord(all, 'street') || containsWord(all, 'address') || containsWord(all, 'addr') || 
         /address\s*line\s*1|street\s*address|line\s*1/i.test(all)) &&
        !containsWord(all, 'city') && !containsWord(all, 'state') && !containsWord(all, 'province') &&
        !containsWord(all, 'zip') && !containsWord(all, 'postal') && !containsWord(all, 'country') && 
        !containsWord(all, 'pin')) {
      return (p.address && p.address.trim()) || null;
    }
    return null;
  }

  function matchCity(f) {
    var label = normalizeAttr(f.label);
    var name = normalizeAttr(f.name);
    var id = normalizeAttr(f.id);
    var all = (f.label || '') + ' ' + (f.name || '') + ' ' + (f.id || '');
    
    // Match "City", "Town" BUT NOT "Country" or combined fields
    if ((containsWord(all, 'city') || containsWord(all, 'town')) &&
        !containsWord(all, 'country') && !containsWord(all, 'state') && 
        !containsWord(all, 'province') && !containsWord(all, 'zip') && 
        !containsWord(all, 'postal') && !containsWord(all, 'pin')) {
      return (p.city && p.city.trim()) || null;
    }
    return null;
  }

  function matchState(f) {
    var all = (f.label || '') + ' ' + (f.name || '') + ' ' + (f.id || '');
    
    // Match "State", "Province", "State/Province", "ST" BUT NOT "Country" 
    if ((containsWord(all, 'state') || containsWord(all, 'province') || containsWord(all, 'state province')) &&
        !containsWord(all, 'country') && !containsWord(all, 'city') && !containsWord(all, 'zip') && 
        !containsWord(all, 'postal') && !containsWord(all, 'pin')) {
      return (p.state && p.state.trim()) || null;
    }
    return null;
  }

  function matchZip(f) {
    var all = (f.label || '') + ' ' + (f.name || '') + ' ' + (f.id || '') + ' ' + (f.placeholder || '');
    
    // Match "Zip", "ZIP Code", "Postal Code", "PIN", "PIN Code", "Pincode" — comprehensive matching
    if ((containsWord(all, 'zip') || containsWord(all, 'postal') || containsWord(all, 'pin') || containsWord(all, 'pincode')) ||
        /zip\s*code|postal\s*code|pin\s*code|pincode|\bpin\b|\bzip\b/i.test(all)) {
      // Exclude "spine", "pinned", "pint" etc — make sure it's actually postal related
      if (!/spine|pinned|pint|alpine|pine|pineapple/i.test(all)) {
        return (p.pinCode && p.pinCode.trim()) || null;
      }
    }
    return null;
  }

  function matchCountry(f) {
    var all = (f.label || '') + ' ' + (f.name || '') + ' ' + (f.id || '');
    
    // Match "Country" ONLY (strict to avoid matching other fields)
    if ((containsWord(all, 'country') || /\bcountry\b/i.test(all)) &&
        !containsWord(all, 'city') && !containsWord(all, 'state') && !containsWord(all, 'address') &&
        !containsWord(all, 'street') && !containsWord(all, 'zip') && !containsWord(all, 'postal')) {
      return (p.country && p.country.trim()) || null;
    }
    return null;
  }

  function matchFirstName(f) {
    var label = normalizeAttr(f.label);
    if ((containsWord(f.label || '', 'first') && containsWord(f.label || '', 'name')) ||
        normalizeAttr(f.name).indexOf('firstname') !== -1 || 
        normalizeAttr(f.id).indexOf('firstname') !== -1) {
      return (p.firstName && p.firstName.trim()) || null;
    }
    return null;
  }

  function matchLastName(f) {
    var label = normalizeAttr(f.label);
    if ((containsWord(f.label || '', 'last') && containsWord(f.label || '', 'name')) ||
        containsWord(f.label || '', 'surname') ||
        normalizeAttr(f.name).indexOf('lastname') !== -1 ||
        normalizeAttr(f.id).indexOf('lastname') !== -1) {
      return (p.lastName && p.lastName.trim()) || null;
    }
    return null;
  }

  function matchEmail(f) {
    if (containsWord(f.label || '', 'email') || containsWord(f.name || '', 'email') ||
        normalizeAttr(f.type) === 'email') {
      return (p.email && p.email.trim()) || null;
    }
    return null;
  }

  function matchPhone(f) {
    if ((containsWord(f.label || '', 'phone') || containsWord(f.label || '', 'mobile') ||
         containsWord(f.label || '', 'contact')) &&
        !containsWord(f.label || '', 'alternate') && !containsWord(f.label || '', 'alt')) {
      return (p.phone && p.phone.trim()) || null;
    }
    return null;
  }

  function matchAltPhone(f) {
    if ((containsWord(f.label || '', 'phone') || containsWord(f.label || '', 'mobile')) &&
        (containsWord(f.label || '', 'alternate') || containsWord(f.label || '', 'alt'))) {
      return (p.altPhone && p.altPhone.trim()) || null;
    }
    return null;
  }

  function matchSkills(f) {
    if (containsWord(f.label || '', 'skills') || containsWord(f.label || '', 'skill') ||
        containsWord(f.name || '', 'skills') || 
        /skill\s*set/i.test(f.label || '')) {
      return (resumeData.skills && resumeData.skills.length) ? resumeData.skills.slice(0, 20).join(', ') : null;
    }
    return null;
  }

  // === RUN MATCHERS ===
  fields.forEach(function(f) {
    if (matchedFields[f.fieldId]) return; // Already matched
    
    var value = null;
    // Priority order: names > contact > address > location > skills
    if (!value) value = matchFirstName(f);
    if (!value) value = matchLastName(f);
    if (!value) value = matchEmail(f);
    if (!value) value = matchPhone(f);
    if (!value) value = matchAltPhone(f);
    if (!value) value = matchStreet(f);
    if (!value) value = matchCity(f);
    if (!value) value = matchState(f);
    if (!value) value = matchZip(f);
    if (!value) value = matchCountry(f);
    if (!value) value = matchSkills(f);
    
    if (value) {
      preMap[f.fieldId] = value;
      matchedFields[f.fieldId] = true;
    }
  });

  return preMap;
}

// ── Storage (Promise-wrapped for Firefox MV2) ──────────────────────────────────

function storageGet(key) {
  return new Promise(function(resolve, reject) {
    chrome.storage.local.get(key, function(result) {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve(result);
    });
  });
}

function storageSet(obj) {
  return new Promise(function(resolve, reject) {
    chrome.storage.local.set(obj, function() {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
}

async function getResumeData() {
  var result = await storageGet('resumeData');
  return result.resumeData || getDefaultResumeTemplate();
}

async function saveResumeData(data) {
  await storageSet({ resumeData: data });
  return { saved: true };
}

async function getSettings() {
  var result = await storageGet('settings');
  return Object.assign(
    { groqApiKey: '', autoFill: true, showConfirmation: true, highlightUnfilled: true },
    result.settings || {}
  );
}

async function saveSettings(newSettings) {
  await storageSet({ settings: newSettings });
  return { saved: true };
}

async function testApiKey(apiKey) {
  // Try each model until one works (to find a working model too)
  for (var i = 0; i < GROQ_MODELS.length; i++) {
    try {
      var response = await fetch(GROQ_API_URL, {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: GROQ_MODELS[i],
          messages: [{ role: 'user', content: 'Say ok.' }],
          max_tokens: 5
        })
      });
      if (response.ok) return { valid: true, model: GROQ_MODELS[i] };
      var e = {};
      try { e = await response.json(); } catch(_) {}
      var msg = (e.error && e.error.message) || ('HTTP ' + response.status);
      if (response.status === 401) return { valid: false, error: 'Invalid API key: ' + msg };
      // 404 model not found — try next
    } catch (err) {
      return { valid: false, error: 'Network error: ' + err.message };
    }
  }
  return { valid: false, error: 'No working model found — check your API key' };
}

function getDefaultResumeTemplate() {
  return {
    personal: {
      firstName: '', lastName: '', email: '', phone: '', altPhone: '',
      address: '', city: '', state: '', pinCode: '', country: 'India',
      linkedIn: '', website: '', github: '', summary: '',
      gender: '', dateOfBirth: '', maritalStatus: ''
    },
    experience: [],
    education: [
      { school: '', degree: "Bachelor's", field: '', startDate: '', endDate: '', gpa: '', percentage: '', location: '' }
    ],
    skills: [],
    languages: ['English', 'Hindi'],
    certifications: [],
    ctcCurrent: '',
    ctcExpected: '',
    noticePeriod: 'Immediately',
    totalExperience: '0',
    fresher: true,
    sscPercentage: '',
    hscPercentage: '',
    ugPercentage: '',
    pgPercentage: '',
    workAuthorization: 'Indian Citizen',
    category: 'General',
    differentlyAbled: 'No'
  };
}
