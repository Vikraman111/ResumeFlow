// ResumeFlow profile: schema (single source of truth for the settings UI and the
// fill engine), defaults, storage helpers and migration from the v2 data format.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  var STATES = [
    ['Andaman and Nicobar Islands', 'AN'], ['Andhra Pradesh', 'AP'], ['Arunachal Pradesh', 'AR'], ['Assam', 'AS'],
    ['Bihar', 'BR'], ['Chandigarh', 'CH'], ['Chhattisgarh', 'CG'], ['Dadra and Nagar Haveli and Daman and Diu', 'DH'],
    ['Delhi', 'DL'], ['Goa', 'GA'], ['Gujarat', 'GJ'], ['Haryana', 'HR'], ['Himachal Pradesh', 'HP'],
    ['Jammu and Kashmir', 'JK'], ['Jharkhand', 'JH'], ['Karnataka', 'KA'], ['Kerala', 'KL'], ['Ladakh', 'LA'],
    ['Lakshadweep', 'LD'], ['Madhya Pradesh', 'MP'], ['Maharashtra', 'MH'], ['Manipur', 'MN'], ['Meghalaya', 'ML'],
    ['Mizoram', 'MZ'], ['Nagaland', 'NL'], ['Odisha', 'OD'], ['Puducherry', 'PY'], ['Punjab', 'PB'],
    ['Rajasthan', 'RJ'], ['Sikkim', 'SK'], ['Tamil Nadu', 'TN'], ['Telangana', 'TS'], ['Tripura', 'TR'],
    ['Uttar Pradesh', 'UP'], ['Uttarakhand', 'UK'], ['West Bengal', 'WB']
  ];

  var YES_NO = ['Yes', 'No'];
  var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var NOTICE = [
    { value: '0', label: 'Immediate joiner' }, { value: '15', label: '15 days' }, { value: '30', label: '30 days (1 month)' },
    { value: '45', label: '45 days' }, { value: '60', label: '60 days (2 months)' }, { value: '90', label: '90 days (3 months)' }
  ];

  function eduFields(prefix, opts) {
    var f = [];
    if (opts.degree) f.push({ path: prefix + '.degree', label: 'Degree', placeholder: opts.degreePh, important: opts.important });
    if (opts.board) f.push({ path: prefix + '.board', label: 'Board', placeholder: 'CBSE / ICSE / State Board' });
    if (opts.branch) f.push({ path: prefix + '.branch', label: opts.branchLabel || 'Branch / Specialisation', placeholder: opts.branchPh, important: opts.important && opts.degree });
    f.push({ path: prefix + '.school', label: opts.schoolLabel, placeholder: opts.schoolPh, important: opts.important });
    if (opts.university) f.push({ path: prefix + '.university', label: 'University', placeholder: 'Anna University' });
    if (opts.city) f.push({ path: prefix + '.city', label: 'City', placeholder: 'Chennai' });
    var monthHelp = 'Optional. Some sites (Oracle) need the month to save an education entry.';
    if (opts.startYear) f.push({ path: prefix + '.startMonth', label: 'Start month', type: 'select', options: MONTH_NAMES, help: monthHelp });
    if (opts.startYear) f.push({ path: prefix + '.startYear', label: 'Start year', type: 'number', placeholder: '2020' });
    if (opts.startYear) f.push({ path: prefix + '.endMonth', label: 'End month', type: 'select', options: MONTH_NAMES, help: monthHelp });
    f.push({ path: prefix + '.year', label: opts.yearLabel || 'Year of passing', type: 'number', placeholder: '2024', important: opts.important });
    f.push({ path: prefix + '.percentage', label: 'Percentage (%)', type: 'number', placeholder: '85.4', help: 'Fill percentage, CGPA or both — the form decides which one is used.' });
    f.push({ path: prefix + '.cgpa', label: 'CGPA (out of 10)', type: 'number', placeholder: '8.6' });
    return f;
  }

  // Each section renders as a card in the settings page.
  var SECTIONS = [
    {
      id: 'personal', title: 'Personal details', icon: '👤',
      fields: [
        { path: 'personal.prefix', label: 'Prefix', type: 'select', options: ['Mr', 'Ms', 'Mrs', 'Dr', 'Mx'], help: 'For "Prefix / Salutation" dropdowns. Leave empty to use Mr or Ms from your gender.' },
        { path: 'personal.firstName', label: 'First name', important: true, autocomplete: 'given-name' },
        { path: 'personal.middleName', label: 'Middle name' },
        { path: 'personal.lastName', label: 'Last name / Surname', important: true, autocomplete: 'family-name' },
        { path: 'personal.preferredName', label: 'Preferred name', help: 'Used when a form asks what you like to be called.' },
        { path: 'personal.fatherName', label: "Father's / Guardian's name" },
        { path: 'personal.motherName', label: "Mother's name" },
        { path: 'personal.gender', label: 'Gender', type: 'select', options: ['Male', 'Female', 'Other', 'Prefer not to say'], important: true },
        { path: 'personal.dob', label: 'Date of birth', type: 'date', important: true },
        { path: 'personal.maritalStatus', label: 'Marital status', type: 'select', options: ['Single', 'Married', 'Divorced', 'Widowed'] },
        { path: 'personal.nationality', label: 'Nationality', placeholder: 'Indian' },
        { path: 'personal.category', label: 'Category', type: 'select', options: ['General', 'OBC', 'SC', 'ST', 'EWS', 'Prefer not to say'], help: 'Only some campus / PSU forms ask this. Never sent to AI.' },
        { path: 'personal.pwd', label: 'Person with disability (PwD)', type: 'select', options: YES_NO },
        { path: 'personal.languages', label: 'Languages known', placeholder: 'English, Hindi, Tamil' }
      ]
    },
    {
      id: 'contact', title: 'Contact & links', icon: '📞',
      fields: [
        { path: 'contact.email', label: 'Email', type: 'email', important: true, autocomplete: 'email' },
        { path: 'contact.phone', label: 'Mobile number', type: 'tel', important: true, placeholder: '9876543210', help: '10 digits, without +91. Country code is added automatically when a form needs it.' },
        { path: 'contact.altPhone', label: 'Alternate mobile', type: 'tel' },
        { path: 'contact.linkedin', label: 'LinkedIn URL', type: 'url', important: true, placeholder: 'https://www.linkedin.com/in/you' },
        { path: 'contact.github', label: 'GitHub URL', type: 'url' },
        { path: 'contact.portfolio', label: 'Portfolio / website', type: 'url' }
      ]
    },
    {
      id: 'address', title: 'Address', icon: '🏠',
      fields: [
        { path: 'address.current.line1', label: 'Address line 1', important: true, placeholder: 'Flat / house no., street' },
        { path: 'address.current.line2', label: 'Address line 2', placeholder: 'Area / locality / landmark' },
        { path: 'address.current.city', label: 'City', important: true },
        { path: 'address.current.district', label: 'District' },
        { path: 'address.current.state', label: 'State', type: 'select', options: STATES.map(function (s) { return s[0]; }), important: true },
        { path: 'address.current.pin', label: 'PIN code', type: 'text', important: true, placeholder: '600001' },
        { path: 'address.current.country', label: 'Country', placeholder: 'India' },
        { path: 'address.permanentSame', label: 'Permanent address same as current?', type: 'select', options: YES_NO },
        { path: 'address.permanent.line1', label: 'Permanent address line 1', showIf: ['address.permanentSame', 'No'] },
        { path: 'address.permanent.line2', label: 'Permanent address line 2', showIf: ['address.permanentSame', 'No'] },
        { path: 'address.permanent.city', label: 'Permanent city', showIf: ['address.permanentSame', 'No'] },
        { path: 'address.permanent.district', label: 'Permanent district', showIf: ['address.permanentSame', 'No'] },
        { path: 'address.permanent.state', label: 'Permanent state', type: 'select', options: STATES.map(function (s) { return s[0]; }), showIf: ['address.permanentSame', 'No'] },
        { path: 'address.permanent.pin', label: 'Permanent PIN code', showIf: ['address.permanentSame', 'No'] }
      ]
    },
    {
      id: 'career', title: 'Job preferences & experience', icon: '💼',
      fields: [
        { path: 'career.status', label: 'Fresher or experienced?', type: 'select', options: ['Fresher', 'Experienced'], important: true },
        { path: 'career.expYears', label: 'Total experience — years', type: 'number', placeholder: '0' },
        { path: 'career.expMonths', label: 'Total experience — months', type: 'number', placeholder: '0', help: 'Extra months on top of the years (0–11).' },
        { path: 'career.currentCompany', label: 'Current company', showIf: ['career.status', 'Experienced'] },
        { path: 'career.currentTitle', label: 'Current designation', showIf: ['career.status', 'Experienced'] },
        { path: 'career.currentCity', label: 'Current location (city)', help: 'Leave empty to use your address city.' },
        { path: 'career.currentCtc', label: 'Current CTC (LPA)', type: 'number', placeholder: '6.5', help: 'Lakhs per annum. Freshers can leave this empty or 0. Converted to rupees when a form asks in ₹.' },
        { path: 'career.expectedCtc', label: 'Expected CTC (LPA)', type: 'number', placeholder: '8', important: true },
        { path: 'career.noticeDays', label: 'Notice period', type: 'select', options: NOTICE, important: true },
        { path: 'career.lastWorkingDay', label: 'Last working day (if serving notice)', type: 'date' },
        { path: 'career.earliestJoin', label: 'Earliest joining date', type: 'date', help: 'Leave empty — it is calculated from your notice period.' },
        { path: 'career.relocate', label: 'Willing to relocate?', type: 'select', options: YES_NO, important: true },
        { path: 'career.preferredLocations', label: 'Preferred locations', placeholder: 'Bengaluru, Chennai, Hyderabad' },
        { path: 'career.workMode', label: 'Work mode preference', type: 'select', options: ['Any', 'On-site', 'Hybrid', 'Remote'] },
        { path: 'career.headline', label: 'Profile headline', placeholder: 'Full-stack developer, React + Node' },
        { path: 'career.summary', label: 'Profile summary / about me', type: 'textarea', important: true, help: 'Used for "Tell us about yourself" style questions.' }
      ]
    },
    { id: 'edu-ug', title: 'Graduation (UG)', icon: '🎓', fields: eduFields('edu.ug', { degree: true, degreePh: 'B.E / B.Tech / B.Sc / BCA / B.Com', branch: true, branchPh: 'Computer Science', schoolLabel: 'College', schoolPh: 'PSG College of Technology', university: true, city: true, startYear: true, important: true }) },
    { id: 'edu-pg', title: 'Post-graduation (PG)', icon: '🎓', fields: eduFields('edu.pg', { degree: true, degreePh: 'M.Tech / MBA / MCA / M.Sc', branch: true, schoolLabel: 'College', university: true, city: true, startYear: true }) },
    { id: 'edu-hsc', title: 'Class 12', icon: '📘', fields: eduFields('edu.hsc', { board: true, branch: true, branchLabel: 'Stream', branchPh: 'Science (PCM)', schoolLabel: 'School', city: true, important: true }) },
    { id: 'edu-diploma', title: 'Diploma (if any)', icon: '📘', fields: eduFields('edu.diploma', { branch: true, schoolLabel: 'Institute', board: true, city: true, startYear: true }) },
    { id: 'edu-ssc', title: 'Class 10', icon: '📗', fields: eduFields('edu.ssc', { board: true, schoolLabel: 'School', city: true, important: true }) },
    {
      id: 'edu-extra', title: 'Backlogs and gaps', icon: '📝',
      fields: [
        { path: 'edu.highest', label: 'Highest qualification', type: 'select', options: ['Post-graduation', 'Graduation', 'Diploma', 'Class 12'], important: true },
        { path: 'edu.backlogs', label: 'Active backlogs / arrears', type: 'number', placeholder: '0' },
        { path: 'edu.backlogHistory', label: 'Total backlogs ever (history)', type: 'number', placeholder: '0' },
        { path: 'edu.gapYears', label: 'Education gap (years)', type: 'number', placeholder: '0' },
        { path: 'edu.gapReason', label: 'Reason for gap (if any)' }
      ]
    },
    {
      id: 'skills', title: 'Skills & certifications', icon: '🛠️',
      fields: [
        { path: 'skills.list', label: 'Skills', type: 'tags', important: true, placeholder: 'Type a skill and press Enter' },
        { path: 'skills.certifications', label: 'Certifications', type: 'tags', placeholder: 'AWS Cloud Practitioner' }
      ]
    },
    {
      id: 'other', title: 'Common screening questions', icon: '❓',
      fields: [
        { path: 'other.howHeard', label: 'How did you hear about us?', placeholder: 'LinkedIn' },
        { path: 'other.referral', label: 'Referred by (employee name)', placeholder: 'Leave empty if none' },
        { path: 'other.workedBefore', label: 'Worked at / applied to this company before?', type: 'select', options: YES_NO },
        { path: 'other.relativesHere', label: 'Relatives / friends working there?', type: 'select', options: YES_NO },
        { path: 'other.bondOk', label: 'OK with service agreement / bond?', type: 'select', options: YES_NO },
        { path: 'other.travelOk', label: 'Willing to travel?', type: 'select', options: YES_NO },
        { path: 'other.shiftsOk', label: 'OK with rotational / night shifts?', type: 'select', options: YES_NO },
        { path: 'other.passport', label: 'Have a valid passport?', type: 'select', options: YES_NO },
        { path: 'other.laptop', label: 'Have a laptop + stable internet?', type: 'select', options: YES_NO }
      ]
    }
  ];

  function defaults() {
    return {
      version: 3,
      personal: { prefix: '', firstName: '', middleName: '', lastName: '', preferredName: '', fatherName: '', motherName: '', gender: '', dob: '', maritalStatus: '', nationality: 'Indian', category: '', pwd: 'No', languages: 'English, Hindi' },
      contact: { email: '', phone: '', altPhone: '', linkedin: '', github: '', portfolio: '' },
      address: {
        current: { line1: '', line2: '', city: '', district: '', state: '', pin: '', country: 'India' },
        permanentSame: 'Yes',
        permanent: { line1: '', line2: '', city: '', district: '', state: '', pin: '', country: 'India' }
      },
      career: { status: 'Fresher', expYears: '0', expMonths: '0', currentCompany: '', currentTitle: '', currentCity: '', currentCtc: '', expectedCtc: '', noticeDays: '0', lastWorkingDay: '', earliestJoin: '', relocate: 'Yes', preferredLocations: '', workMode: 'Any', headline: '', summary: '' },
      edu: {
        highest: 'Graduation', backlogs: '0', backlogHistory: '0', gapYears: '0', gapReason: '',
        ug: {}, pg: {}, hsc: {}, diploma: {}, ssc: {}
      },
      skills: { list: [], certifications: [] },
      other: { howHeard: 'LinkedIn', referral: '', workedBefore: 'No', relativesHere: 'No', bondOk: 'Yes', travelOk: 'Yes', shiftsOk: 'Yes', passport: 'No', laptop: 'Yes' },
      experience: [] // [{company, title, location, start:'YYYY-MM', end:'YYYY-MM', current:bool, description}]
    };
  }

  function defaultSettings() {
    return {
      ai: {
        provider: 'none',
        keys: {},      // provider id -> api key
        models: {},    // provider id -> model id
        baseUrls: {}   // provider id -> base url (local / custom)
      },
      fill: {
        overwrite: false,     // replace values already present in the form
        useAI: true,          // ask AI for questions the rules + saved answers can't answer
        attachResume: true,   // attach stored resume PDF to resume upload fields
        showPanel: true,
        autoNext: true,       // after you press Autofill, also fill new steps of the same form
        addEntries: true,     // click "Add another" for extra jobs / degrees
        trackApplications: true
      },
      ui: { theme: 'system' } // 'system' | 'light' | 'dark'
    };
  }

  function getPath(obj, path) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null) return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function setPath(obj, path, value) {
    var parts = path.split('.');
    var cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function isPlainObject(v) { return v && typeof v === 'object' && !Array.isArray(v); }

  // Deep merge `src` onto `base` (both left untouched) — used to fill gaps with defaults.
  function merge(base, src) {
    var out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!isPlainObject(src)) return src === undefined ? out : src;
    Object.keys(src).forEach(function (k) {
      if (isPlainObject(src[k]) && isPlainObject(base[k])) out[k] = merge(base[k], src[k]);
      else if (src[k] !== undefined) out[k] = src[k];
    });
    return out;
  }

  function isFilled(v) {
    if (Array.isArray(v)) return v.length > 0;
    return v !== undefined && v !== null && String(v).trim() !== '';
  }

  function allFields() {
    var out = [];
    SECTIONS.forEach(function (s) { s.fields.forEach(function (f) { out.push(f); }); });
    return out;
  }

  function isVisibleField(profile, f) {
    if (!f.showIf) return true;
    return String(getPath(profile, f.showIf[0]) || '') === f.showIf[1];
  }

  function completeness(profile) {
    var imp = allFields().filter(function (f) { return f.important && isVisibleField(profile, f); });
    var done = imp.filter(function (f) { return isFilled(getPath(profile, f.path)); });
    var missing = imp.filter(function (f) { return !isFilled(getPath(profile, f.path)); });
    return {
      percent: imp.length ? Math.round(done.length * 100 / imp.length) : 100,
      missing: missing.map(function (f) { return f.label; })
    };
  }

  // ---- Migration from ResumeFlow v2 (`resumeData` + `settings.groqApiKey`) ----
  function lakhs(v) {
    if (!isFilled(v)) return '';
    var s = String(v).toLowerCase().replace(/,/g, '');
    var n = parseFloat(s.replace(/[^0-9.]/g, ''));
    if (isNaN(n)) return '';
    if (/lpa|lakh|lac|\bl\b/.test(s)) return String(n);
    if (n >= 10000) return String(Math.round(n / 1000) / 100); // rupees -> lakhs
    return String(n);
  }

  function noticeToDays(v) {
    var s = String(v || '').toLowerCase();
    if (!s || /immediate/.test(s)) return '0';
    var n = parseFloat(s.replace(/[^0-9.]/g, ''));
    if (isNaN(n)) return '0';
    if (/month/.test(s)) n = n * 30;
    if (/week/.test(s)) n = n * 7;
    return String(Math.round(n));
  }

  function migrateV2(old, oldSettings) {
    var p = defaults();
    var op = old.personal || {};
    p.personal.firstName = op.firstName || '';
    p.personal.lastName = op.lastName || '';
    p.personal.gender = op.gender || '';
    p.personal.dob = op.dateOfBirth || '';
    p.personal.maritalStatus = op.maritalStatus || '';
    p.personal.category = old.category || '';
    p.personal.pwd = old.differentlyAbled === 'Yes' ? 'Yes' : 'No';
    if (Array.isArray(old.languages) && old.languages.length) p.personal.languages = old.languages.join(', ');
    p.contact.email = op.email || '';
    p.contact.phone = String(op.phone || '').replace(/^\+?91[\s-]*/, '').replace(/\D/g, '').slice(-10);
    p.contact.altPhone = String(op.altPhone || '').replace(/\D/g, '').slice(-10);
    p.contact.linkedin = op.linkedIn || '';
    p.contact.github = op.github || '';
    p.contact.portfolio = op.website || '';
    p.address.current.line1 = op.address || '';
    p.address.current.city = op.city || '';
    p.address.current.state = op.state || '';
    p.address.current.pin = op.pinCode || '';
    p.address.current.country = op.country || 'India';
    p.career.summary = op.summary || '';
    p.career.status = old.fresher === false ? 'Experienced' : 'Fresher';
    p.career.expYears = String(parseFloat(old.totalExperience) || 0);
    p.career.currentCtc = lakhs(old.ctcCurrent);
    p.career.expectedCtc = lakhs(old.ctcExpected);
    p.career.noticeDays = noticeToDays(old.noticePeriod);
    p.edu.ssc.percentage = old.sscPercentage || '';
    p.edu.hsc.percentage = old.hscPercentage || '';
    p.edu.ug.percentage = old.ugPercentage || '';
    p.edu.pg.percentage = old.pgPercentage || '';
    (old.education || []).forEach(function (e) {
      var d = String(e.degree || '').toLowerCase();
      var lvl = /master|m\.?tech|mba|mca|m\.?sc/.test(d) ? 'pg' : /12th|intermediate/.test(d) ? 'hsc' : /10th|high school/.test(d) ? 'ssc' : /diploma/.test(d) ? 'diploma' : 'ug';
      var t = p.edu[lvl];
      if (e.school) t.school = e.school;
      if (e.field) t.branch = e.field;
      if (lvl === 'ug' || lvl === 'pg') t.degree = t.degree || '';
      if (e.endDate) t.year = String(e.endDate).slice(0, 4);
      if (e.startDate) t.startYear = String(e.startDate).slice(0, 4);
      var sc = String(e.percentage || e.gpa || '');
      if (sc) { if (parseFloat(sc) <= 10) t.cgpa = sc.replace(/[^0-9.]/g, ''); else t.percentage = sc.replace(/[^0-9.]/g, ''); }
      if (e.location) t.city = e.location;
    });
    if (p.edu.pg.school) p.edu.highest = 'Post-graduation';
    p.skills.list = Array.isArray(old.skills) ? old.skills.slice() : [];
    p.skills.certifications = Array.isArray(old.certifications) ? old.certifications.slice() : [];
    p.experience = (old.experience || []).map(function (e) {
      return { company: e.company || '', title: e.title || '', location: e.location || '', start: e.startDate || '', end: e.endDate || '', current: !!e.current, description: e.description || '' };
    });
    var cur = p.experience.filter(function (e) { return e.current; })[0];
    if (cur) { p.career.currentCompany = cur.company; p.career.currentTitle = cur.title; }

    var s = defaultSettings();
    if (oldSettings && oldSettings.groqApiKey) {
      s.ai.provider = 'groq';
      s.ai.keys.groq = oldSettings.groqApiKey;
    }
    return { profile: p, settings: s };
  }

  // ---- Storage ----
  async function loadAll() {
    var api = RF.api;
    var got = await api.storage.local.get(['profile', 'settings3', 'answers', 'resumeFile', 'resumeData', 'settings']);
    if (!got.profile && got.resumeData) {
      var m = migrateV2(got.resumeData, got.settings);
      await api.storage.local.set({ profile: m.profile, settings3: m.settings });
      got.profile = m.profile;
      got.settings3 = m.settings;
    }
    return {
      profile: merge(defaults(), got.profile || {}),
      settings: merge(defaultSettings(), got.settings3 || {}),
      answers: Array.isArray(got.answers) ? got.answers : [],
      resumeFile: got.resumeFile || null
    };
  }

  // Applies the saved theme to an extension page (popup / settings).
  function applyTheme(theme) {
    var root = document.documentElement;
    if (theme === 'light' || theme === 'dark') root.setAttribute('data-theme', theme);
    else root.removeAttribute('data-theme');
    try { localStorage.setItem('rf-theme', theme || 'system'); } catch (e) { /* ignore */ }
  }

  function saveProfile(profile) { return RF.api.storage.local.set({ profile: profile }); }
  function saveSettings(settings) { return RF.api.storage.local.set({ settings3: settings }); }
  function saveAnswers(answers) { return RF.api.storage.local.set({ answers: answers }); }

  // ---- Helpers shared by engine + AI ----
  function fullName(p) {
    return [p.personal.firstName, p.personal.middleName, p.personal.lastName].filter(isFilled).join(' ');
  }

  // Compact, non-sensitive profile summary sent to AI providers. Category / PwD /
  // DOB / father's name and other identity data are deliberately left out.
  function aiSummary(p) {
    var e = p.edu;
    function edu(x) {
      if (!x) return undefined;
      var o = {};
      ['degree', 'branch', 'school', 'university', 'board', 'year', 'percentage', 'cgpa'].forEach(function (k) { if (isFilled(x[k])) o[k] = x[k]; });
      return Object.keys(o).length ? o : undefined;
    }
    var s = {
      name: fullName(p),
      city: p.career.currentCity || p.address.current.city,
      state: p.address.current.state,
      status: p.career.status,
      experience: (p.career.expYears || '0') + ' years ' + (p.career.expMonths || '0') + ' months',
      currentCompany: p.career.currentCompany,
      currentTitle: p.career.currentTitle,
      currentCtcLPA: p.career.currentCtc,
      expectedCtcLPA: p.career.expectedCtc,
      noticePeriodDays: p.career.noticeDays,
      willingToRelocate: p.career.relocate,
      preferredLocations: p.career.preferredLocations,
      workMode: p.career.workMode,
      headline: p.career.headline,
      summary: p.career.summary ? String(p.career.summary).slice(0, 900) : undefined,
      skills: p.skills.list && p.skills.list.length ? p.skills.list.join(', ') : undefined,
      certifications: p.skills.certifications && p.skills.certifications.length ? p.skills.certifications.join(', ') : undefined,
      languages: p.personal.languages,
      highestQualification: e.highest,
      graduation: edu(e.ug), postGraduation: edu(e.pg), class12: edu(e.hsc), diploma: edu(e.diploma), class10: edu(e.ssc),
      activeBacklogs: e.backlogs,
      linkedin: p.contact.linkedin, github: p.contact.github, portfolio: p.contact.portfolio,
      workHistory: (p.experience || []).slice(0, 4).map(function (x) {
        return { company: x.company, title: x.title, from: x.start, to: x.current ? 'present' : x.end, description: x.description ? String(x.description).slice(0, 300) : undefined };
      }),
      screening: p.other
    };
    Object.keys(s).forEach(function (k) {
      if (!isFilled(s[k]) && !isPlainObject(s[k])) delete s[k];
      else if (Array.isArray(s[k]) && !s[k].length) delete s[k];
      else if (s[k] === undefined) delete s[k];
    });
    return s;
  }

  RF.profile = {
    STATES: STATES, SECTIONS: SECTIONS, NOTICE: NOTICE,
    defaults: defaults, defaultSettings: defaultSettings,
    getPath: getPath, setPath: setPath, merge: merge, isFilled: isFilled,
    allFields: allFields, isVisibleField: isVisibleField, completeness: completeness,
    migrateV2: migrateV2, loadAll: loadAll,
    saveProfile: saveProfile, saveSettings: saveSettings, saveAnswers: saveAnswers, applyTheme: applyTheme,
    fullName: fullName, aiSummary: aiSummary
  };
})(globalThis);
