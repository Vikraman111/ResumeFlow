// ResumeFlow Options Page
// Firefox MV2: chrome.runtime.sendMessage uses callbacks, not Promises natively.
// We wrap every call in a Promise manually.

function sendMsg(message) {
  return new Promise(function(resolve, reject) {
    chrome.runtime.sendMessage(message, function(response) {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!response) {
        reject(new Error('No response from background script'));
        return;
      }
      if (response.success === false) {
        reject(new Error(response.error || 'Background error'));
        return;
      }
      // background wraps result in { success: true, data: ... }
      resolve(response.data !== undefined ? response.data : response);
    });
  });
}

let resumeData = null;
let settings = {};

document.addEventListener('DOMContentLoaded', function() {
  loadData();
  setupNavigation();
  setupSkillsInputs();
  setupSave();
  setupApiTest();
  bindAddButtons();
});

async function loadData() {
  try {
    resumeData = await sendMsg({ type: 'GET_RESUME' });
    settings = await sendMsg({ type: 'GET_SETTINGS' });

    if (!resumeData) resumeData = {};
    if (!settings) settings = {};

    populatePersonal();
    populateExperience();
    populateEducation();
    populateSkills();
    populateSettings();
    populateIndianFields();
  } catch (err) {
    console.error('Failed to load data:', err);
    showBanner('Could not load saved data. Background script may not be ready — try closing and reopening this page.', 'error');
  }
}

// --- Navigation ---
function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(function(btn) {
    btn.addEventListener('click', function() {
      var section = btn.dataset.section;
      switchSection(section);
      document.querySelectorAll('.nav-item').forEach(function(b) { b.classList.remove('active'); });
      btn.classList.add('active');
    });
  });
}

function switchSection(name) {
  document.querySelectorAll('.section').forEach(function(s) { s.classList.remove('active'); });
  var el = document.getElementById('section-' + name);
  if (el) el.classList.add('active');
}

// --- Personal Info ---
function populatePersonal() {
  var p = (resumeData && resumeData.personal) || {};
  var fields = ['firstName','lastName','email','phone','altPhone','address','city','state','pinCode','country',
                'linkedIn','github','website','summary','gender','dateOfBirth','maritalStatus'];
  fields.forEach(function(f) {
    var el = document.getElementById(f);
    if (el && p[f] !== undefined && p[f] !== null) el.value = p[f];
  });
}

function collectPersonal() {
  var fields = ['firstName','lastName','email','phone','altPhone','address','city','state','pinCode','country',
                'linkedIn','github','website','summary','gender','dateOfBirth','maritalStatus'];
  var personal = {};
  fields.forEach(function(f) {
    var el = document.getElementById(f);
    if (el) personal[f] = el.value.trim();
  });
  return personal;
}

// --- Indian-specific fields ---
function populateIndianFields() {
  var d = resumeData || {};
  var fields = ['ctcCurrent','ctcExpected','noticePeriod','totalExperience',
                'sscPercentage','hscPercentage','ugPercentage','pgPercentage',
                'workAuthorization','category','differentlyAbled'];
  fields.forEach(function(f) {
    var el = document.getElementById(f);
    if (el && d[f] !== undefined && d[f] !== null) el.value = d[f];
  });
  // fresher checkbox
  var fresherEl = document.getElementById('fresher');
  if (fresherEl) fresherEl.checked = !!d.fresher;
}

function collectIndianFields() {
  var fields = ['ctcCurrent','ctcExpected','noticePeriod','totalExperience',
                'sscPercentage','hscPercentage','ugPercentage','pgPercentage',
                'workAuthorization','category','differentlyAbled'];
  var data = {};
  fields.forEach(function(f) {
    var el = document.getElementById(f);
    if (el) data[f] = el.value.trim();
  });
  var fresherEl = document.getElementById('fresher');
  data.fresher = fresherEl ? fresherEl.checked : false;
  return data;
}

// --- Experience ---
var experiences = [];

function populateExperience() {
  experiences = (resumeData && resumeData.experience) ? resumeData.experience.slice() : [];
  renderExperiences();
}

function getEmptyExperience() {
  return { company: '', title: '', startDate: '', endDate: '', current: false, description: '', location: '' };
}

function renderExperiences() {
  var container = document.getElementById('experience-list');
  container.innerHTML = '';
  if (experiences.length === 0) {
    container.innerHTML = '<p style="color:var(--text3);font-size:13px;padding:8px 0;">No experience added yet. Click below to add.</p>';
    return;
  }
  experiences.forEach(function(exp, i) {
    container.appendChild(createExperienceItem(exp, i));
  });
}

function createExperienceItem(exp, index) {
  var div = document.createElement('div');
  div.className = 'array-item';
  div.innerHTML =
    '<div class="array-item-header">' +
      '<span class="array-item-title">Experience ' + (index + 1) + '</span>' +
      '<button class="array-remove-btn" type="button">Remove</button>' +
    '</div>' +
    '<div class="form-grid">' +
      '<div class="form-field"><label>Company / Organization</label>' +
        '<input type="text" data-field="company" value="' + esc(exp.company) + '" placeholder="Infosys, TCS, Startup..."></div>' +
      '<div class="form-field"><label>Job Title / Role</label>' +
        '<input type="text" data-field="title" value="' + esc(exp.title) + '" placeholder="Software Engineer, Intern..."></div>' +
      '<div class="form-field"><label>Location</label>' +
        '<input type="text" data-field="location" value="' + esc(exp.location) + '" placeholder="Bengaluru, Mumbai..."></div>' +
      '<div class="form-field"><label>Start Date</label>' +
        '<input type="month" data-field="startDate" value="' + esc(exp.startDate) + '"></div>' +
      '<div class="form-field"><label>End Date</label>' +
        '<input type="month" data-field="endDate" value="' + esc(exp.endDate) + '" ' + (exp.current ? 'disabled' : '') + '></div>' +
      '<div class="form-field" style="display:flex;align-items:center;padding-top:22px;">' +
        '<label class="current-label"><input type="checkbox" data-field="current" ' + (exp.current ? 'checked' : '') + '> Currently working here</label></div>' +
      '<div class="form-field span-2"><label>Key Responsibilities & Achievements</label>' +
        '<textarea data-field="description" rows="3" placeholder="Describe your work, tech stack, achievements...">' + esc(exp.description) + '</textarea></div>' +
    '</div>';

  // Wire up inputs
  div.querySelectorAll('input, textarea').forEach(function(el) {
    el.addEventListener('change', function() {
      var field = el.dataset.field;
      if (field === 'current') {
        experiences[index].current = el.checked;
        var endInput = div.querySelector('[data-field="endDate"]');
        if (endInput) endInput.disabled = el.checked;
      } else {
        experiences[index][field] = el.value;
      }
    });
    el.addEventListener('input', function() {
      var field = el.dataset.field;
      if (field !== 'current') experiences[index][field] = el.value;
    });
  });

  div.querySelector('.array-remove-btn').addEventListener('click', function() {
    experiences.splice(index, 1);
    renderExperiences();
  });
  return div;
}

// --- Education ---
var educations = [];

function populateEducation() {
  educations = (resumeData && resumeData.education) ? resumeData.education.slice() : [getEmptyEducation()];
  renderEducations();
}

function getEmptyEducation() {
  return { school: '', degree: "Bachelor's", field: '', startDate: '', endDate: '', gpa: '', percentage: '', location: '' };
}

function renderEducations() {
  var container = document.getElementById('education-list');
  container.innerHTML = '';
  educations.forEach(function(edu, i) {
    container.appendChild(createEducationItem(edu, i));
  });
}

function createEducationItem(edu, index) {
  var degrees = ['High School / 10th','Intermediate / 12th',"Bachelor's (B.Tech/B.E/BCA/B.Sc/BA/B.Com)",
    "Master's (M.Tech/MBA/MCA/M.Sc)","Ph.D.","Diploma","Certificate","Other"];
  var degreeOpts = degrees.map(function(d) {
    return '<option value="' + d + '" ' + (edu.degree === d ? 'selected' : '') + '>' + d + '</option>';
  }).join('');

  var div = document.createElement('div');
  div.className = 'array-item';
  div.innerHTML =
    '<div class="array-item-header">' +
      '<span class="array-item-title">Education ' + (index + 1) + '</span>' +
      '<button class="array-remove-btn" type="button">Remove</button>' +
    '</div>' +
    '<div class="form-grid">' +
      '<div class="form-field span-2"><label>School / College / University</label>' +
        '<input type="text" data-field="school" value="' + esc(edu.school) + '" placeholder="IIT Delhi, VIT, Pune University..."></div>' +
      '<div class="form-field"><label>Degree / Level</label>' +
        '<select data-field="degree"><option value="">Select...</option>' + degreeOpts + '</select></div>' +
      '<div class="form-field"><label>Field / Branch / Stream</label>' +
        '<input type="text" data-field="field" value="' + esc(edu.field) + '" placeholder="Computer Science, ECE, Commerce..."></div>' +
      '<div class="form-field"><label>Percentage / CGPA</label>' +
        '<input type="text" data-field="percentage" value="' + esc(edu.percentage) + '" placeholder="8.5 CGPA or 85%"></div>' +
      '<div class="form-field"><label>Location</label>' +
        '<input type="text" data-field="location" value="' + esc(edu.location) + '" placeholder="Delhi, Chennai..."></div>' +
      '<div class="form-field"><label>Start Year</label>' +
        '<input type="month" data-field="startDate" value="' + esc(edu.startDate) + '"></div>' +
      '<div class="form-field"><label>End Year (or expected)</label>' +
        '<input type="month" data-field="endDate" value="' + esc(edu.endDate) + '"></div>' +
    '</div>';

  div.querySelectorAll('input, select').forEach(function(el) {
    el.addEventListener('change', function() { educations[index][el.dataset.field] = el.value; });
    el.addEventListener('input', function() { educations[index][el.dataset.field] = el.value; });
  });

  div.querySelector('.array-remove-btn').addEventListener('click', function() {
    educations.splice(index, 1);
    renderEducations();
  });
  return div;
}

// --- Skills/Tags ---
var skills = [], languages = [], certifications = [];

function populateSkills() {
  skills = (resumeData && Array.isArray(resumeData.skills)) ? resumeData.skills.slice() : [];
  languages = (resumeData && Array.isArray(resumeData.languages)) ? resumeData.languages.slice() : [];
  certifications = (resumeData && Array.isArray(resumeData.certifications)) ? resumeData.certifications.slice() : [];
  renderTags('skills-container', skills, 'skill');
  renderTags('languages-container', languages, 'lang');
  renderTags('certifications-container', certifications, 'cert');
}

function renderTags(containerId, items, type) {
  var container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  if (items.length === 0) {
    container.innerHTML = '<span style="color:var(--text3);font-size:12px;">None added yet</span>';
    return;
  }
  items.forEach(function(item, i) {
    var tag = document.createElement('span');
    tag.className = 'skill-tag';
    tag.innerHTML = esc(item) + ' <span class="skill-tag-remove" title="Remove">×</span>';
    tag.querySelector('.skill-tag-remove').addEventListener('click', function() {
      items.splice(i, 1);
      renderTags(containerId, items, type);
    });
    container.appendChild(tag);
  });
}

function setupSkillsInputs() {
  setupTagInput('skill-input', 'add-skill-btn', skills, 'skills-container', 'skill');
  setupTagInput('lang-input', 'add-lang-btn', languages, 'languages-container', 'lang');
  setupTagInput('cert-input', 'add-cert-btn', certifications, 'certifications-container', 'cert');
}

function setupTagInput(inputId, btnId, arr, containerId, type) {
  var input = document.getElementById(inputId);
  var btn = document.getElementById(btnId);
  if (!input || !btn) return;

  function add() {
    var val = input.value.trim();
    if (val && arr.indexOf(val) === -1) {
      arr.push(val);
      input.value = '';
      renderTags(containerId, arr, type);
    }
    input.focus();
  }
  btn.addEventListener('click', add);
  input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); add(); } });
}

// --- Settings ---
function populateSettings() {
  var s = settings || {};
  var keyEl = document.getElementById('groqApiKey');
  if (keyEl) keyEl.value = s.groqApiKey || '';
  var autoFillEl = document.getElementById('autoFill');
  if (autoFillEl) autoFillEl.checked = s.autoFill !== false;
  var confirmEl = document.getElementById('showConfirmation');
  if (confirmEl) confirmEl.checked = s.showConfirmation !== false;
  var highlightEl = document.getElementById('highlightUnfilled');
  if (highlightEl) highlightEl.checked = s.highlightUnfilled !== false;
}

function collectSettings() {
  return {
    groqApiKey: (document.getElementById('groqApiKey') || {}).value || '',
    autoFill: document.getElementById('autoFill') ? document.getElementById('autoFill').checked : true,
    showConfirmation: document.getElementById('showConfirmation') ? document.getElementById('showConfirmation').checked : true,
    highlightUnfilled: document.getElementById('highlightUnfilled') ? document.getElementById('highlightUnfilled').checked : true
  };
}

// --- Save ---
function setupSave() {
  var btn = document.getElementById('save-all-btn');
  if (btn) btn.addEventListener('click', saveAll);
}

function bindAddButtons() {
  var addExpBtn = document.getElementById('add-experience');
  if (addExpBtn) {
    addExpBtn.onclick = function() {
      experiences.push(getEmptyExperience());
      renderExperiences();
      addExpBtn.scrollIntoView({ behavior: 'smooth' });
    };
  }
  var addEduBtn = document.getElementById('add-education');
  if (addEduBtn) {
    addEduBtn.onclick = function() {
      educations.push(getEmptyEducation());
      renderEducations();
      addEduBtn.scrollIntoView({ behavior: 'smooth' });
    };
  }
}

async function saveAll() {
  var btn = document.getElementById('save-all-btn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Saving...'; }

  try {
    // Sync any remaining direct DOM edits into arrays
    syncArrayInputs();

    var data = {
      personal: collectPersonal(),
      experience: experiences.slice(),
      education: educations.slice(),
      skills: skills.slice(),
      languages: languages.slice(),
      certifications: certifications.slice()
    };
    // Merge Indian-specific fields
    var indFields = collectIndianFields();
    Object.assign(data, indFields);

    var newSettings = collectSettings();

    await sendMsg({ type: 'SAVE_RESUME', data: data });
    await sendMsg({ type: 'SAVE_SETTINGS', settings: newSettings });

    // Update local state
    resumeData = data;
    settings = newSettings;

    if (btn) { btn.classList.add('saved'); btn.innerHTML = '✅ Saved!'; }
    var status = document.getElementById('save-status');
    if (status) status.classList.add('show');

    setTimeout(function() {
      if (btn) { btn.classList.remove('saved'); btn.innerHTML = '<span>💾</span> Save All Changes'; btn.disabled = false; }
      if (status) status.classList.remove('show');
    }, 2500);

  } catch (err) {
    console.error('Save error:', err);
    if (btn) { btn.innerHTML = '❌ ' + (err.message || 'Save failed'); btn.disabled = false; }
    showBanner('Save failed: ' + err.message, 'error');
    setTimeout(function() {
      if (btn) btn.innerHTML = '<span>💾</span> Save All Changes';
    }, 3000);
  }
}

function syncArrayInputs() {
  // Sync experience inputs
  document.querySelectorAll('#experience-list .array-item').forEach(function(item, i) {
    if (!experiences[i]) return;
    item.querySelectorAll('[data-field]').forEach(function(el) {
      var field = el.dataset.field;
      if (!field) return;
      if (el.type === 'checkbox') {
        experiences[i][field] = el.checked;
      } else {
        experiences[i][field] = el.value;
      }
    });
  });
  // Sync education inputs
  document.querySelectorAll('#education-list .array-item').forEach(function(item, i) {
    if (!educations[i]) return;
    item.querySelectorAll('[data-field]').forEach(function(el) {
      var field = el.dataset.field;
      if (field) educations[i][field] = el.value;
    });
  });
}

// --- API Test ---
function setupApiTest() {
  var btn = document.getElementById('test-api-btn');
  if (!btn) return;
  btn.addEventListener('click', async function() {
    var key = (document.getElementById('groqApiKey') || {}).value || '';
    if (!key) {
      btn.textContent = '⚠️ Enter key first';
      btn.className = 'test-btn error';
      setTimeout(function() { btn.textContent = 'Test Key'; btn.className = 'test-btn'; }, 2000);
      return;
    }
    btn.textContent = 'Testing...';
    btn.className = 'test-btn';
    btn.disabled = true;

    try {
      var result = await sendMsg({ type: 'TEST_API_KEY', apiKey: key });
      if (result && result.valid) {
        btn.textContent = '✅ Key Valid!';
        btn.className = 'test-btn success';
      } else {
        btn.textContent = '❌ Invalid';
        btn.className = 'test-btn error';
        btn.title = (result && result.error) || 'Invalid key';
      }
    } catch(err) {
      btn.textContent = '❌ Error';
      btn.className = 'test-btn error';
      btn.title = err.message;
    }

    btn.disabled = false;
    setTimeout(function() { btn.textContent = 'Test Key'; btn.className = 'test-btn'; btn.title = ''; }, 3000);
  });
}

function showBanner(msg, type) {
  var existing = document.getElementById('rf-banner');
  if (existing) existing.remove();
  var el = document.createElement('div');
  el.id = 'rf-banner';
  el.style.cssText = 'position:fixed;top:16px;right:16px;z-index:9999;padding:12px 18px;border-radius:10px;font-size:13px;max-width:380px;line-height:1.5;' +
    (type === 'error'
      ? 'background:rgba(239,68,68,0.15);border:1px solid rgba(239,68,68,0.35);color:#fca5a5;'
      : 'background:rgba(16,185,129,0.15);border:1px solid rgba(16,185,129,0.35);color:#6ee7b7;');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(function() { if (el.parentNode) el.remove(); }, 5000);
}

function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
