// ResumeFlow background (Chrome: MV3 service worker, Firefox: MV3 event page).
/* global importScripts */
if (typeof importScripts === 'function') {
  importScripts('../common/api.js', '../common/profile.js', '../common/providers.js');
}

(function (g) {
  'use strict';
  var RF = g.RF;
  var api = RF.api;

  var CONTENT_FILES = [
    'common/api.js', 'common/profile.js', 'common/providers.js',
    'content/matcher.js', 'content/dom.js', 'content/panel.js', 'content/main.js'
  ];

  api.runtime.onInstalled.addListener(function (details) {
    if (details.reason === 'install') api.runtime.openOptionsPage();
    // Migrate v2 data eagerly so the popup shows the right profile straight away.
    RF.profile.loadAll().catch(function () { /* ignore */ });
  });

  api.commands.onCommand.addListener(function (command) {
    if (command !== 'fill-form') return;
    api.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
      if (tabs && tabs[0]) fillTab(tabs[0].id).catch(function (e) { console.warn('[ResumeFlow] shortcut:', e.message); });
    });
  });

  api.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    handle(msg, sender).then(sendResponse, function (err) {
      sendResponse({ error: (err && err.message) || String(err) });
    });
    return true; // async response
  });

  async function handle(msg) {
    switch (msg && msg.type) {
      case 'RF_FILL_TAB': return fillTab(msg.tabId);
      case 'RF_CLEAR_TAB': return clearTab(msg.tabId);
      case 'RF_AI_ANSWER': return aiAnswer(msg.questions, msg.page || {});
      case 'RF_TEST_PROVIDER': return RF.providers.test(RF.providers.resolve(msg.ai, msg.providerId));
      case 'RF_LIST_MODELS': return { models: await RF.providers.listModels(RF.providers.resolve(msg.ai, msg.providerId)) };
      default: throw new Error('Unknown message ' + (msg && msg.type));
    }
  }

  function restricted(url) {
    if (!url) return false; // no tabs permission for this URL — activeTab still lets us try
    return /^(chrome|edge|brave|about|moz-extension|chrome-extension|view-source|devtools|resource|data):/i.test(url) ||
      /^https:\/\/(chrome\.google\.com\/webstore|chromewebstore\.google\.com|addons\.mozilla\.org|microsoftedge\.microsoft\.com\/addons)/i.test(url);
  }

  async function inject(tabId) {
    try {
      await api.scripting.executeScript({ target: { tabId: tabId, allFrames: true }, files: CONTENT_FILES });
      return true;
    } catch (e) {
      // Some frames (sandboxed / restricted) can't be injected — fall back to the top frame.
      await api.scripting.executeScript({ target: { tabId: tabId }, files: CONTENT_FILES });
      return false;
    }
  }

  async function runInFrames(tabId, allFrames, cmd) {
    var results = await api.scripting.executeScript({
      target: allFrames ? { tabId: tabId, allFrames: true } : { tabId: tabId },
      func: function (c) {
        if (!globalThis.RF || !globalThis.RF.run) return { fields: 0 };
        c.top = window === window.top;
        return globalThis.RF.run(c);
      },
      args: [cmd]
    });
    return (results || []).map(function (r) { return r && r.result; }).filter(Boolean);
  }

  async function fillTab(tabId) {
    var tab = await api.tabs.get(tabId);
    if (restricted(tab.url)) throw new Error('Browsers do not let extensions run on this page. Open a job application form and try again.');
    var all = await inject(tabId);
    var res = await runInFrames(tabId, all, { type: 'fill' });
    var sum = { fields: 0, filled: 0, profile: 0, saved: 0, ai: 0, resume: 0, needs: 0, skippedExisting: 0, aiError: '', busy: false, error: '' };
    res.forEach(function (r) {
      if (r.busy) sum.busy = true;
      if (r.error) sum.error = r.error;
      ['fields', 'filled', 'profile', 'saved', 'ai', 'resume', 'needs', 'skippedExisting'].forEach(function (k) { sum[k] += r[k] || 0; });
      if (r.aiError) sum.aiError = r.aiError;
    });
    if (!sum.fields && !sum.busy && !sum.error) {
      await runInFrames(tabId, false, { type: 'toast', message: 'ResumeFlow: no form fields found on this page.', level: 'warn' }).catch(function () {});
    }
    return sum;
  }

  async function clearTab(tabId) {
    try { await runInFrames(tabId, true, { type: 'clear' }); } catch (e) { /* page may not have ResumeFlow injected */ }
    return { cleared: true };
  }

  // ---------- AI ----------
  var SYSTEM = [
    'You fill job application forms for an Indian job seeker, using ONLY the candidate profile provided.',
    'Rules:',
    '1. Write as the candidate, in first person, concise and professional.',
    '2. For "single choice" questions the answer MUST be one of the given options, copied exactly. For "multiple choice" return a JSON array of options copied exactly.',
    '3. Yes/No questions: answer from the profile. For willingness / comfort questions (learning, relocation, shifts, travel) that the profile does not cover, answer "Yes".',
    '4. Never invent facts. If the answer needs a number, date, name, ID, score, salary or employer that is not in the profile, OMIT that question.',
    '5. Long text questions: 2-5 sentences tailored to the question (and the company, if known). Respect maxLength.',
    '6. Never answer questions about passwords, government IDs, bank details or legal declarations.',
    'Output ONLY JSON, no markdown: {"answers": {"<question id>": "<answer>" }}. Leave out questions you cannot answer.'
  ].join('\n');

  async function aiAnswer(questions, page) {
    if (!Array.isArray(questions) || !questions.length) return { answers: {} };
    var data = await RF.profile.loadAll();
    var cfg = RF.providers.resolve(data.settings.ai);
    if (!RF.providers.isReady(cfg)) throw new Error('No AI provider set up');
    if (RF.providers.sendsOffDevice(cfg) && (await RF.providers.hasConsent()) === false) {
      throw new Error('Firefox needs your OK before profile details are sent to ' + cfg.name + '. Open ResumeFlow Settings → AI provider and click "Allow".');
    }
    var summary = RF.profile.aiSummary(data.profile);
    var user = [
      'Job page: ' + (page.title || '') + (page.host ? ' (' + page.host + ')' : ''),
      'Candidate profile (JSON):', JSON.stringify(summary),
      'Questions (JSON):', JSON.stringify(questions)
    ].join('\n');
    var text = await RF.providers.chat(cfg, { system: SYSTEM, user: user, maxTokens: Math.min(4000, 300 + 180 * questions.length) });
    var parsed = RF.providers.parseJSON(text);
    if (!parsed) throw new Error(cfg.name + ' did not return valid JSON. Try again or pick a stronger model.');
    var answers = parsed.answers || parsed;
    if (Array.isArray(answers)) {
      var o = {};
      answers.forEach(function (a) { if (a && (a.id || a.fieldId)) o[a.id || a.fieldId] = a.answer !== undefined ? a.answer : a.value; });
      answers = o;
    }
    var ids = {};
    questions.forEach(function (q) { ids[q.id] = true; });
    var clean = {};
    Object.keys(answers || {}).forEach(function (k) {
      var v = answers[k];
      if (!ids[k] || v === null || v === undefined) return;
      if (typeof v === 'object' && !Array.isArray(v)) v = v.answer || v.value;
      if (v === '' || /^(n\/?a|unknown|not (provided|available|specified))$/i.test(String(v).trim())) return;
      clean[k] = v;
    });
    return { answers: clean };
  }

  // Exposed for automated tests
  g.__resumeflowTest = { fillTab: fillTab, aiAnswer: aiAnswer };
})(globalThis);
