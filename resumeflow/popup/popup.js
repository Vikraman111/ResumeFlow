// ResumeFlow Popup — Firefox MV2 compatible
// State persists across popup open/close via chrome.storage.local

function sendMsg(message) {
  return new Promise(function(resolve, reject) {
    chrome.runtime.sendMessage(message, function(response) {
      if (chrome.runtime.lastError) { reject(new Error(chrome.runtime.lastError.message)); return; }
      if (!response) { reject(new Error('No response from background. Try reloading the extension.')); return; }
      if (response.success === false) { reject(new Error(response.error || 'Background error')); return; }
      resolve(response.data !== undefined ? response.data : response);
    });
  });
}

// Persist state so closing/reopening popup keeps results
function savePopupState(state) {
  chrome.storage.local.set({ popupState: state });
}

function loadPopupState(cb) {
  chrome.storage.local.get('popupState', function(result) {
    cb(result.popupState || null);
  });
}

function clearPopupState() {
  chrome.storage.local.remove('popupState');
}

document.addEventListener('DOMContentLoaded', function() {
  init();
});

async function init() {
  await loadProfile();
  await checkApiKey();
  restoreState();   // Restore last fill results if popup was closed
  bindEvents();
}

function restoreState() {
  loadPopupState(function(state) {
    if (!state) return;

    // Restore result message
    if (state.resultType && state.resultHtml) {
      showResult(state.resultType, state.resultHtml);
    }

    // Restore stats
    if (state.stats) {
      document.getElementById('stat-filled').textContent  = state.stats.filled  || 0;
      document.getElementById('stat-confirm').textContent = state.stats.confirm || 0;
      document.getElementById('stat-manual').textContent  = state.stats.manual  || 0;
      document.getElementById('stats-row').style.display  = 'grid';
    }

    // Restore status dot
    if (state.statusType && state.statusText) {
      setStatus(state.statusType, state.statusText);
    }

    // Show "last filled" info
    if (state.timestamp) {
      var ago = getTimeAgo(state.timestamp);
      var info = document.getElementById('last-fill-info');
      if (info) info.textContent = 'Last fill: ' + ago;
    }
  });
}

function getTimeAgo(ts) {
  var diff = Math.floor((Date.now() - ts) / 1000);
  if (diff < 60) return diff + 's ago';
  if (diff < 3600) return Math.floor(diff/60) + 'm ago';
  return Math.floor(diff/3600) + 'h ago';
}

async function loadProfile() {
  try {
    var resume = await sendMsg({ type: 'GET_RESUME' });
    if (resume && resume.personal) {
      var p = resume.personal;
      var name = [p.firstName, p.lastName].filter(Boolean).join(' ');
      document.getElementById('profile-name').textContent  = name || 'No profile set';
      document.getElementById('profile-email').textContent = p.email || 'Add your info in settings →';
    }
  } catch (err) {
    console.warn('[ResumeFlow Popup] loadProfile:', err.message);
  }
}

async function checkApiKey() {
  try {
    var settings = await sendMsg({ type: 'GET_SETTINGS' });
    if (!settings || !settings.groqApiKey) {
      document.getElementById('api-warning').style.display = 'flex';
      setStatus('warning', 'API key needed');
    } else {
      setStatus('ready', 'Ready to fill');
    }
  } catch (err) {
    setStatus('error', 'Background not ready');
    document.getElementById('api-warning').style.display = 'flex';
  }
}

function bindEvents() {
  document.getElementById('fill-btn').addEventListener('click', handleFill);
  document.getElementById('settings-btn').addEventListener('click', openSettings);
  document.getElementById('settings-quick-btn').addEventListener('click', openSettings);
  document.getElementById('go-settings').addEventListener('click', openSettings);
  document.getElementById('scan-btn').addEventListener('click', handleScan);
  document.getElementById('clear-btn').addEventListener('click', handleClear);
  document.getElementById('clear-fills-btn').addEventListener('click', handleClear);
  document.getElementById('edit-resume-btn').addEventListener('click', openSettings);
  document.getElementById('profile-edit-btn').addEventListener('click', openSettings);
  document.getElementById('help-link').addEventListener('click', showHelp);
}

async function handleFill() {
  var btn  = document.getElementById('fill-btn');
  var icon = btn.querySelector('.fill-btn-icon');
  btn.disabled = true;
  btn.classList.add('loading');
  icon.textContent = '⟳';
  setStatus('info', 'Scanning fields...');
  showProgress(true);
  hideResult();
  document.getElementById('stats-row').style.display = 'none';

  try {
    var tab = await getActiveTab();
    if (!tab) { showResult('error', '❌ No active tab found.'); setStatus('error', 'No tab'); return; }

    setStatus('info', 'AI is mapping fields...');
    animateProgress();

    var result = await sendMsg({ type: 'FILL_FORM', tabId: tab.id });
    showProgress(false);

    if (result && result.success) {
      var stats = { filled: result.filled || 0, confirm: result.confirmNeeded || 0, manual: result.unmapped || 0 };
      document.getElementById('stat-filled').textContent  = stats.filled;
      document.getElementById('stat-confirm').textContent = stats.confirm;
      document.getElementById('stat-manual').textContent  = stats.manual;
      document.getElementById('stats-row').style.display  = 'grid';

      var legend = '';
      if (stats.confirm > 0) legend += '<br><span style="color:var(--amber)">🟡 ' + stats.confirm + ' field(s) need confirmation — see panel on page</span>';
      if (stats.manual  > 0) legend += '<br><span style="color:#60a5fa">🔵 ' + stats.manual  + ' field(s) highlighted amber — fill manually</span>';

      var msg = '✅ Filled <strong>' + stats.filled + '</strong> field' + (stats.filled !== 1 ? 's' : '') + legend;
      showResult('success', msg);
      setStatus('ready', 'Fill complete!');

      // Persist state
      savePopupState({
        resultType: 'success', resultHtml: msg,
        stats: stats,
        statusType: 'ready', statusText: 'Fill complete!',
        timestamp: Date.now(),
        tabId: tab.id
      });

    } else if (result && result.fieldCount === 0) {
      setStatus('warning', 'No fields found');
      showResult('error', '❌ No fillable form fields found on this page.');
    } else {
      var errMsg = (result && result.error) || 'Could not fill form.';
      setStatus('warning', 'Incomplete');
      showResult('error', '❌ ' + errMsg);
    }

  } catch (err) {
    showProgress(false);
    var msg = err.message || 'Unknown error';
    if (msg.toLowerCase().includes('api key') || msg.toLowerCase().includes('groq')) {
      setStatus('error', 'API key missing');
      showResult('error', '❌ ' + msg + '<br>Go to Settings → add your Groq API key.');
    } else if (msg.includes('Could not establish') || msg.includes('Receiving end')) {
      setStatus('warning', 'Page not accessible');
      showResult('error', '❌ Cannot access this page. Refresh it then try again.');
    } else {
      setStatus('error', 'Error occurred');
      showResult('error', '❌ ' + msg);
    }
  } finally {
    btn.disabled = false;
    btn.classList.remove('loading');
    icon.textContent = '⚡';
  }
}

async function handleScan() {
  setStatus('info', 'Scanning...');
  try {
    var tab = await getActiveTab();
    if (!tab) { showResult('error', '❌ No active tab.'); return; }
    var result = await sendMsg({ type: 'SCAN_FIELDS', tabId: tab.id });
    var count = (result && result.count) || 0;
    setStatus('ready', 'Found ' + count + ' fields');
    showResult('info', '🔍 Found <strong>' + count + '</strong> fillable fields on this page.');
  } catch (err) {
    setStatus('error', 'Scan failed');
    showResult('error', '❌ ' + err.message);
  }
}

async function handleClear() {
  try {
    var tab = await getActiveTab();
    if (tab) await sendMsg({ type: 'CLEAR_FILLS', tabId: tab.id });
  } catch(e) {}
  document.getElementById('stats-row').style.display = 'none';
  hideResult();
  clearPopupState();
  setStatus('ready', 'Cleared');
  var info = document.getElementById('last-fill-info');
  if (info) info.textContent = '';
}

function getActiveTab() {
  return new Promise(function(resolve) {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      resolve((tabs && tabs[0]) ? tabs[0] : null);
    });
  });
}

function openSettings() {
  if (chrome.runtime.openOptionsPage) chrome.runtime.openOptionsPage();
  else chrome.tabs.create({ url: chrome.runtime.getURL('options/options.html') });
}

function showHelp() {
  showResult('info',
    '<strong>How to use ResumeFlow:</strong><br>' +
    '1. Settings → add Groq API key (free at console.groq.com)<br>' +
    '2. Fill in your profile data and Save<br>' +
    '3. Open any job/internship form<br>' +
    '4. Click "Autofill" or press Alt+Shift+F<br><br>' +
    '<strong>Legend:</strong><br>' +
    '🟢 Green border = auto-filled &nbsp; 🟡 Amber = fill manually'
  );
}

function setStatus(type, text) {
  var dot  = document.getElementById('status-dot');
  var stxt = document.getElementById('status-text');
  dot.className = 'status-dot';
  dot.style.background = dot.style.boxShadow = '';
  if (type === 'warning') dot.classList.add('warning');
  else if (type === 'error') dot.classList.add('error');
  else if (type === 'info') { dot.style.background = '#6366f1'; dot.style.boxShadow = '0 0 6px rgba(99,102,241,0.6)'; }
  if (stxt) stxt.textContent = text;
}

function showResult(type, html) {
  var el = document.getElementById('result-msg');
  if (el) { el.className = 'result-msg show ' + type; el.innerHTML = html; }
}
function hideResult() {
  var el = document.getElementById('result-msg');
  if (el) el.className = 'result-msg';
}
function showProgress(show) {
  var bar = document.getElementById('progress-bar');
  if (bar) bar.className = show ? 'progress-bar show' : 'progress-bar';
  if (!show) { var f = document.getElementById('progress-fill'); if (f) f.style.width = '0%'; }
}
function animateProgress() {
  var fill = document.getElementById('progress-fill');
  if (!fill) return;
  var w = 0;
  var iv = setInterval(function() {
    w = Math.min(w + Math.random() * 12, 85);
    fill.style.width = w + '%';
    if (w >= 85) clearInterval(iv);
  }, 250);
}
