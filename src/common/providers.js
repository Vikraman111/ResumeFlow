// AI providers. Everything is plain fetch() so the extension needs no build step or SDKs.
// "openai" kind = any OpenAI-compatible /chat/completions API (Groq, OpenAI, OpenRouter,
// Gemini's OpenAI endpoint, Ollama, LM Studio, llama.cpp, vLLM, Jan, ...).
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  var PROVIDERS = [
    { id: 'none', short: 'Off', name: 'Off — rules + saved answers only', kind: 'none', needsKey: false },
    { id: 'groq', short: 'Groq', name: 'Groq (free tier, fast)', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, defaultModel: 'llama-3.3-70b-versatile', keyUrl: 'https://console.groq.com/keys' },
    { id: 'openai', short: 'OpenAI', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, defaultModel: 'gpt-4.1-mini', keyUrl: 'https://platform.openai.com/api-keys' },
    { id: 'anthropic', short: 'Claude', name: 'Anthropic (Claude)', kind: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', needsKey: true, defaultModel: 'claude-opus-5-5', keyUrl: 'https://console.anthropic.com/settings/keys', hint: 'claude-haiku-5-5 is a much cheaper choice that works well for forms.' },
    { id: 'openrouter', short: 'OpenRouter', name: 'OpenRouter (many models, one key)', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, defaultModel: 'meta-llama/llama-3.3-70b-instruct', keyUrl: 'https://openrouter.ai/keys' },
    { id: 'gemini', short: 'Gemini', name: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, defaultModel: 'gemini-2.5-flash', keyUrl: 'https://aistudio.google.com/apikey' },
    { id: 'ollama', short: 'Ollama', name: 'Ollama (local, on your laptop)', kind: 'openai', baseUrl: 'http://localhost:11434/v1', needsKey: false, local: true, defaultModel: 'llama3.1:8b' },
    { id: 'lmstudio', short: 'LM Studio', name: 'LM Studio (local, on your laptop)', kind: 'openai', baseUrl: 'http://localhost:1234/v1', needsKey: false, local: true, defaultModel: '' },
    { id: 'custom', short: 'Custom server', name: 'Custom OpenAI-compatible server', kind: 'openai', baseUrl: '', needsKey: false, local: true, defaultModel: '' }
  ];

  function getProvider(id) {
    for (var i = 0; i < PROVIDERS.length; i++) if (PROVIDERS[i].id === id) return PROVIDERS[i];
    return PROVIDERS[0];
  }

  // Resolve the effective config for the selected provider from settings.ai
  function resolve(ai, overrideId) {
    var id = overrideId || (ai && ai.provider) || 'none';
    var p = getProvider(id);
    var base = ((ai && ai.baseUrls && ai.baseUrls[id]) || p.baseUrl || '').trim().replace(/\/+$/, '');
    return {
      id: p.id, name: p.name, short: p.short || p.name, kind: p.kind, local: !!p.local, needsKey: p.needsKey,
      baseUrl: base,
      key: ((ai && ai.keys && ai.keys[id]) || '').trim(),
      model: ((ai && ai.models && ai.models[id]) || p.defaultModel || '').trim()
    };
  }

  function isReady(cfg) {
    if (!cfg || cfg.kind === 'none') return false;
    if (cfg.needsKey && !cfg.key) return false;
    if (!cfg.baseUrl || !cfg.model) return false;
    return true;
  }

  function friendlyError(cfg, status, bodyText) {
    var msg = '';
    try { var j = JSON.parse(bodyText); msg = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { msg = (bodyText || '').slice(0, 200); }
    if (typeof msg !== 'string') msg = JSON.stringify(msg);
    if (status === 401 || status === 403 && !cfg.local) return 'Invalid or unauthorised API key for ' + cfg.name + '. ' + msg;
    if (status === 403 && cfg.id === 'ollama') return 'Ollama refused the request from the extension. Set OLLAMA_ORIGINS to allow browser extensions and restart Ollama (Settings → AI → "Run a model on your laptop" guide).';
    if (status === 404) return 'Model "' + cfg.model + '" or endpoint not found on ' + cfg.name + '. Use "Load models" in Settings to pick one. ' + msg;
    if (status === 429) return cfg.name + ' rate limit hit — wait a minute and try again. ' + msg;
    return cfg.name + ' error ' + status + ': ' + msg;
  }

  async function doFetch(cfg, url, init, timeoutMs) {
    var ctrl = new AbortController();
    var t = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    init.signal = ctrl.signal;
    try {
      return await fetch(url, init);
    } catch (err) {
      if (err && err.name === 'AbortError') throw new Error(cfg.name + ' took too long to answer (' + Math.round(timeoutMs / 1000) + 's).' + (cfg.local ? ' Local models are slow on first load — try again, or use a smaller model.' : ''));
      if (cfg.local) throw new Error('Cannot reach ' + cfg.name + ' at ' + cfg.baseUrl + '. Is it running?' + (cfg.id === 'ollama' ? ' Start the Ollama app or run "ollama serve".' : cfg.id === 'lmstudio' ? ' Open LM Studio → Developer → Start server.' : ''));
      throw new Error('Network error talking to ' + cfg.name + ': ' + (err && err.message));
    } finally {
      clearTimeout(t);
    }
  }

  function openaiHeaders(cfg) {
    var h = { 'Content-Type': 'application/json' };
    if (cfg.key) h.Authorization = 'Bearer ' + cfg.key;
    if (cfg.id === 'openrouter') { h['HTTP-Referer'] = 'https://github.com/Vikraman111/ResumeFlow'; h['X-Title'] = 'ResumeFlow'; }
    return h;
  }

  function anthropicHeaders(cfg) {
    var h = {
      'Content-Type': 'application/json',
      'x-api-key': cfg.key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    if (/^claude-(opus-5|fable-5|sonnet-5-5)/.test(cfg.model)) h['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    return h;
  }

  // Models that think before answering. Their thinking counts toward the token limit, so they
  // get low effort and extra room, or the actual answer comes back empty.
  var REASONING_RE = /gpt-oss|(^|\/)o[1-9](-|$)|gpt-5|deepseek-r1|-r1\b|qwq|qwen3|magistral|reasoning|thinking/i;
  function isReasoningModel(model) { return REASONING_RE.test(String(model || '')); }

  async function chatOpenAI(cfg, req) {
    var url = cfg.baseUrl + '/chat/completions';
    var newOpenAI = cfg.id === 'openai';
    var reasoning = isReasoningModel(cfg.model);
    var body = {
      model: cfg.model,
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.user }]
    };
    var maxT = reasoning ? Math.min(req.maxTokens + 3000, 12000) : req.maxTokens;
    if (newOpenAI) body.max_completion_tokens = maxT;
    else { body.max_tokens = maxT; body.temperature = 0.2; }
    if (reasoning) {
      if (cfg.id === 'openrouter') body.reasoning = { effort: 'low', exclude: true };
      else body.reasoning_effort = 'low';
      if (cfg.id === 'groq' && /gpt-oss/i.test(cfg.model)) body.include_reasoning = false;
    }
    var timeout = req.timeoutMs || (cfg.local ? 180000 : 60000);
    var post = async function () {
      var r = await doFetch(cfg, url, { method: 'POST', headers: openaiHeaders(cfg), body: JSON.stringify(body) }, timeout);
      return { res: r, text: await r.text() };
    };
    var got = await post();
    if (got.res.status === 400 && /temperature|max_tokens|max_completion_tokens|reasoning|include_reasoning/i.test(got.text)) {
      // Some servers reject a parameter — retry once without the optional ones and with the other token-limit name.
      delete body.temperature; delete body.reasoning_effort; delete body.reasoning; delete body.include_reasoning;
      if (/max_tokens|max_completion_tokens/i.test(got.text)) {
        if (body.max_tokens) { body.max_completion_tokens = body.max_tokens; delete body.max_tokens; }
        else { body.max_tokens = body.max_completion_tokens; delete body.max_completion_tokens; }
      }
      got = await post();
    }
    if (!got.res.ok) throw new Error(friendlyError(cfg, got.res.status, got.text));
    var read = function (text) {
      var data = JSON.parse(text);
      var choice = data.choices && data.choices[0];
      var c = choice && choice.message && choice.message.content;
      if (Array.isArray(c)) c = c.map(function (x) { return x.text || ''; }).join('');
      return { content: c, finish: choice && choice.finish_reason };
    };
    var out = read(got.text);
    if (!out.content && out.finish === 'length') {
      // Ran out of room while thinking: one more try with twice the limit.
      if (body.max_tokens) body.max_tokens = Math.min(body.max_tokens * 2, 16000);
      if (body.max_completion_tokens) body.max_completion_tokens = Math.min(body.max_completion_tokens * 2, 16000);
      got = await post();
      if (!got.res.ok) throw new Error(friendlyError(cfg, got.res.status, got.text));
      out = read(got.text);
    }
    if (!out.content) throw new Error(cfg.name + ' returned an empty answer' + (out.finish === 'length' ? ' (ran out of tokens). Try a non-reasoning model.' : '.'));
    return String(out.content);
  }

  async function chatAnthropic(cfg, req) {
    var body = {
      model: cfg.model,
      // Newer Claude models think before answering; thinking tokens count toward max_tokens.
      max_tokens: Math.max(req.maxTokens, 8000),
      system: req.system,
      messages: [{ role: 'user', content: req.user }]
    };
    if (/^claude-(opus|sonnet|haiku|fable|mythos)-5|^claude-opus-4-[5-8]|^claude-sonnet-4-6/.test(cfg.model)) body.output_config = { effort: 'low' };
    if (/^claude-(opus-5|fable-5|sonnet-5-5)/.test(cfg.model)) body.fallbacks = 'default';
    var res = await doFetch(cfg, cfg.baseUrl + '/messages', { method: 'POST', headers: anthropicHeaders(cfg), body: JSON.stringify(body) }, req.timeoutMs || 90000);
    var text = await res.text();
    if (!res.ok) throw new Error(friendlyError(cfg, res.status, text));
    var data = JSON.parse(text);
    if (data.stop_reason === 'refusal') throw new Error('Claude declined to answer this request.');
    var out = (data.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('');
    if (!out) throw new Error('Claude returned an empty answer' + (data.stop_reason === 'max_tokens' ? ' (ran out of tokens).' : '.'));
    return out;
  }

  async function chat(cfg, req) {
    if (!isReady(cfg)) throw new Error('AI provider is not configured. Open ResumeFlow Settings → AI provider.');
    req = Object.assign({ maxTokens: 1500 }, req);
    return cfg.kind === 'anthropic' ? chatAnthropic(cfg, req) : chatOpenAI(cfg, req);
  }

  async function listModels(cfg) {
    if (cfg.kind === 'none') return [];
    if (!cfg.baseUrl) throw new Error('Enter the server URL first.');
    var url = cfg.baseUrl + '/models';
    var headers = cfg.kind === 'anthropic' ? anthropicHeaders(cfg) : openaiHeaders(cfg);
    delete headers['Content-Type'];
    var res = await doFetch(cfg, url + (cfg.kind === 'anthropic' ? '?limit=100' : ''), { method: 'GET', headers: headers }, 20000);
    var text = await res.text();
    if (!res.ok) throw new Error(friendlyError(cfg, res.status, text));
    var data = JSON.parse(text);
    var list = (data.data || data.models || []).map(function (m) { return m.id || m.name; }).filter(Boolean);
    list.sort();
    return list;
  }

  async function test(cfg) {
    var t0 = Date.now();
    var out = await chat(cfg, {
      system: 'You are a JSON API. Reply with JSON only.',
      user: 'Reply with exactly this JSON and nothing else: {"ok":true}',
      maxTokens: 60,
      timeoutMs: cfg.local ? 180000 : 45000
    });
    var parsed = parseJSON(out);
    return { ok: !!(parsed && parsed.ok), ms: Date.now() - t0, model: cfg.model, sample: out.slice(0, 120) };
  }

  // Extract the first JSON object from a model reply (handles ```json fences and chatter).
  function parseJSON(text) {
    if (!text) return null;
    var s = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
    var start = s.indexOf('{');
    if (start === -1) return null;
    var depth = 0, inStr = false, esc = false;
    for (var i = start; i < s.length; i++) {
      var c = s[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) {
          try { return JSON.parse(s.slice(start, i + 1)); } catch (e) { return null; }
        }
      }
    }
    return null;
  }

  // Firefox asks the user before an extension sends personal data off the device.
  var CONSENT = { data_collection: ['personallyIdentifyingInfo', 'websiteContent'] };
  function sendsOffDevice(cfg) {
    return cfg && cfg.kind !== 'none' && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(cfg.baseUrl || '');
  }
  // Resolves true / false on Firefox 140+, null where the browser has no such consent (Chrome, older Firefox).
  async function hasConsent() {
    try { return await RF.api.permissions.contains(CONSENT); } catch (e) { return null; }
  }
  function requestConsent() {
    try { return Promise.resolve(RF.api.permissions.request(CONSENT)).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); }
  }

  RF.providers = { PROVIDERS: PROVIDERS, sendsOffDevice: sendsOffDevice, hasConsent: hasConsent, requestConsent: requestConsent, getProvider: getProvider, resolve: resolve, isReady: isReady, chat: chat, isReasoningModel: isReasoningModel, listModels: listModels, test: test, parseJSON: parseJSON };
})(globalThis);
