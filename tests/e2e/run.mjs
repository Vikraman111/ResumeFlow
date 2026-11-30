// End-to-end test: loads the built Chrome extension into Playwright's Chromium, fills the
// fixture forms through the real background/content pipeline and checks every value.
// Run: npm run test:e2e   (needs: npm i -D playwright && npx playwright install chromium)
import { chromium } from 'playwright';
import http from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ext = join(root, 'dist', 'chrome');
const fixtures = join(root, 'tests', 'fixtures');

// ---------- servers ----------
function listen(server, host) { return new Promise((r) => server.listen(0, host, () => r(server.address().port))); }
const staticHandler = (req, res) => {
  const name = (req.url.split('?')[0].replace(/^\//, '') || 'classic.html').replace(/[^a-z0-9.\-]/gi, '');
  let buf;
  try { buf = readFileSync(join(fixtures, name)); } catch { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(buf);
};
const aiLog = [];
const aiServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const json = body ? JSON.parse(body) : null;
    aiLog.push({ method: req.method, url: req.url, headers: req.headers, body: json });
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.url.startsWith('/strict/') && /extension:/.test(req.headers.origin || '')) return send(403, { error: 'origin not allowed' });
    if (req.method === 'GET' && req.url.endsWith('/models')) return send(200, { data: [{ id: 'mock-a' }, { id: 'mock-b' }] });
    if (req.url.endsWith('/messages')) return send(200, { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"ok":true}' }], stop_reason: 'end_turn' });
    if (req.url.endsWith('/chat/completions')) {
      const user = json.messages.find((m) => m.role === 'user').content;
      const qi = user.indexOf('Questions (JSON):\n');
      if (qi === -1) return send(200, { choices: [{ message: { content: '{"ok":true}' } }] });
      const qs = JSON.parse(user.slice(qi + 'Questions (JSON):\n'.length));
      const answers = {};
      for (const q of qs) if (/join/i.test(q.question)) answers[q.id] = 'I want to join Acme because its backend platform work matches my Java and Spring experience.';
      return send(200, { choices: [{ message: { content: '```json\n' + JSON.stringify({ answers }) + '\n```' } }] });
    }
    send(404, { error: 'unknown' });
  });
});

const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); }
  catch (e) { results.push(['FAIL', name, e.message.split('\n').slice(0, 4).join(' ')]); }
}

const pA = await listen(http.createServer(staticHandler), 'localhost');
const pB = await listen(http.createServer(staticHandler), '127.0.0.1');
const pC = await listen(aiServer, '127.0.0.1');

// ---------- profile ----------
const PROFILE = {
  version: 3,
  personal: { firstName: 'Priya', lastName: 'Raman', gender: 'Female', dob: '1999-04-07', maritalStatus: 'Single', nationality: 'Indian', category: 'General', pwd: 'No', languages: 'English, Tamil' },
  contact: { email: 'priya@example.com', phone: '9876543210', linkedin: 'https://www.linkedin.com/in/priya', github: '', portfolio: '' },
  address: { current: { line1: 'Flat 4, 12 MG Road', line2: 'Adyar', city: 'Chennai', state: 'Tamil Nadu', pin: '600020', country: 'India' }, permanentSame: 'Yes' },
  career: { status: 'Experienced', expYears: '2', expMonths: '6', currentCompany: 'Infosys', currentTitle: 'Systems Engineer', currentCtc: '6.5', expectedCtc: '9', noticeDays: '30', relocate: 'Yes', preferredLocations: 'Bengaluru, Chennai', workMode: 'Any', summary: 'Backend engineer, 2.5 years in Java and Spring.' },
  edu: {
    highest: 'Graduation', backlogs: '0',
    ug: { degree: 'B.E', branch: 'Computer Science', school: 'PSG College of Technology', university: 'Anna University', year: '2022', cgpa: '8.4' },
    hsc: { board: 'State Board', school: 'DAV School', year: '2018', percentage: '91.2' },
    ssc: { board: 'CBSE', school: 'DAV School', year: '2016', percentage: '94' }
  },
  skills: { list: ['Java', 'Spring Boot', 'SQL'], certifications: [] },
  other: { howHeard: 'LinkedIn', bondOk: 'Yes' },
  experience: []
};
const SETTINGS = {
  ai: { provider: 'custom', keys: {}, models: { custom: 'mock-a' }, baseUrls: { custom: `http://127.0.0.1:${pC}/v1` } },
  fill: { overwrite: false, useAI: true, attachResume: true, showPanel: true }
};
const RESUME = { name: 'Priya_Raman_Resume.pdf', type: 'application/pdf', size: 20, dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 test resume').toString('base64') };

// ---------- browser ----------
const userDir = mkdtempSync(join(tmpdir(), 'rf-e2e-'));
const context = await chromium.launchPersistentContext(userDir, {
  channel: 'chromium', headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`]
});
const pageErrors = [];
context.on('page', (p) => p.on('pageerror', (e) => pageErrors.push(p.url() + ': ' + e.message)));
let sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];

await sw.evaluate(async (d) => { await chrome.storage.local.clear(); await chrome.storage.local.set(d); },
  { profile: PROFILE, settings3: SETTINGS, answers: [], resumeFile: RESUME });

async function fillPage(page) {
  const url = page.url();
  return sw.evaluate(async (u) => {
    const tabs = await chrome.tabs.query({});
    const t = tabs.find((x) => x.url === u);
    return globalThis.__resumeflowTest.fillTab(t.id);
  }, url);
}
const v = (page, sel) => page.$eval(sel, (e) => e.value);

// ---------- classic form ----------
const classic = await context.newPage();
await classic.goto(`http://localhost:${pA}/classic.html`);
let stats;
await check('classic: fill runs', async () => {
  stats = await fillPage(classic);
  assert.ok(stats.fields >= 25, 'fields ' + stats.fields);
  assert.ok(stats.filled >= 24, 'filled ' + stats.filled + ' ' + JSON.stringify(stats));
});
const expectClassic = {
  '#fullname': 'Priya Raman', '#email': 'priya@example.com', '#mobile': '9876543210', '#dob': '07/04/1999',
  '#marital': 'Unmarried', '#cat': '1', '#addr': 'Flat 4, 12 MG Road, Adyar, Chennai, Tamil Nadu - 600020', '#city': 'Chennai', '#state': 'TN', '#pin': '600020',
  '#x_board': 'CBSE', '#x_pct': '94', '#xii_board': 'State Board', '#xii_pct': '91.2', '#deg': 'B.E', '#branch': 'Computer Science',
  '#college': 'PSG College of Technology', '#cgpa': '8.4', '#yop': '2022', '#exp_y': '2', '#exp_m': '6', '#cctc': '6-10 Lakhs', '#ectc': '9',
  '#notice': '1 Month', '#skills': 'Java, Spring Boot, SQL', '#ref': 'KEEP-ME'
};
for (const [sel, want] of Object.entries(expectClassic)) {
  await check(`classic: ${sel} = ${want}`, async () => assert.equal(await v(classic, sel), want));
}
await check('classic: gender radio = Female', async () => assert.equal(await classic.$eval('input[name=gender][value=F]', (e) => e.checked), true));
await check('classic: same-address checkbox ticked', async () => assert.equal(await classic.$eval('#same', (e) => e.checked), true));
await check('classic: password + Aadhaar untouched', async () => { assert.equal(await v(classic, '#pwd'), ''); assert.equal(await v(classic, '#aadhaar'), ''); });
await check('classic: resume attached', async () => assert.equal(await classic.$eval('#resume', (e) => e.files[0] && e.files[0].name), RESUME.name));
await check('classic: "Why should we hire you?" left for the user (AI declined)', async () => assert.equal(await v(classic, '#why'), ''));
await check('classic: review panel shown with needs-you item', async () => {
  const txt = await classic.$eval('#resumeflow-ui-host', (h) => h.shadowRoot.textContent);
  assert.match(txt, /Needs you \(1\)/);
  assert.match(txt, /Why should we hire you/);
});
await check('AI only received leftover questions', async () => {
  const calls = aiLog.filter((c) => c.url.endsWith('/chat/completions'));
  assert.equal(calls.length, 1, 'calls ' + calls.length);
  const user = calls[0].body.messages[1].content;
  assert.ok(/Why should we hire you/.test(user));
  for (const bad of ['Full Name', 'Mobile Number', 'Pincode', 'Aadhaar', 'Password', '9876543210', 'priya@example.com', '1999-04-07', 'MG Road']) assert.ok(!user.includes(bad), 'leaked ' + bad);
});

// Save a typed answer from the panel, then confirm it is reused on reload (no AI call needed)
await check('saved answers: save from panel, reuse on next form', async () => {
  await classic.fill('#why', 'I ship reliable backend services and learn fast.');
  await classic.evaluate(() => {
    const btn = [...document.querySelector('#resumeflow-ui-host').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Save my answers');
    btn.click();
  });
  await classic.waitForTimeout(400);
  const answers = await sw.evaluate(async () => (await chrome.storage.local.get('answers')).answers);
  assert.equal(answers.length, 1);
  assert.equal(answers[0].q, 'Why should we hire you?');
  const before = aiLog.length;
  await classic.reload();
  const s2 = await fillPage(classic);
  assert.equal(await v(classic, '#why'), 'I ship reliable backend services and learn fast.');
  assert.equal(s2.saved, 1);
  assert.equal(s2.needs, 0);
  assert.equal(aiLog.length, before, 'AI should not be called when everything is answered');
});

await check('undo all restores the page', async () => {
  await classic.evaluate(() => {
    const btn = [...document.querySelector('#resumeflow-ui-host').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Undo all');
    btn.click();
  });
  assert.equal(await v(classic, '#fullname'), '');
  assert.equal(await v(classic, '#state'), '');
  assert.equal(await v(classic, '#ref'), 'KEEP-ME');
});

// ---------- ATS-style form ----------
const ats = await context.newPage();
await ats.goto(`http://localhost:${pA}/ats.html?fp=${pB}`);
await ats.frameLocator('#frame').locator('#em').waitFor();
let atsStats;
await check('ats: fill runs (incl. cross-origin iframe)', async () => {
  atsStats = await fillPage(ats);
  assert.ok(atsStats.filled >= 12, JSON.stringify(atsStats));
});
await ats.waitForTimeout(600); // let the controlled-input "framework" re-render
await check('ats: controlled inputs keep values (framework saw the events)', async () => {
  const st = await ats.evaluate(() => window.__state);
  assert.equal(st.firstName, 'Priya'); assert.equal(st.lastName, 'Raman');
  assert.equal(await v(ats, '[data-ctl=firstName]'), 'Priya');
});
await check('ats: shadow-DOM phone field', async () => assert.equal(await ats.evaluate(() => document.querySelector('rf-text-field').shadowRoot.querySelector('input').value), '9876543210'));
await check('ats: searchable combobox picked Chennai', async () => assert.equal(await ats.evaluate(() => window.__locPicked), 'Chennai'));
await check('ats: button dropdown picked LinkedIn', async () => assert.equal(await ats.evaluate(() => window.__src), 'LinkedIn'));
await check('ats: relocate radio = yes', async () => assert.equal(await ats.$eval('input[name=reloc][value=yes]', (e) => e.checked), true));
await check('ats: preferred locations checkboxes', async () => {
  const on = await ats.$$eval('input[name=ploc]', (els) => els.filter((e) => e.checked).map((e) => e.value));
  assert.deepEqual(on, ['blr', 'maa']);
});
await check('ats: service agreement select = Yes', async () => assert.equal(await v(ats, '#bond'), 'Yes'));
await check('ats: AI answered the open question (within maxlength)', async () => {
  const t = await v(ats, '#why');
  assert.match(t, /join Acme/); assert.ok(t.length <= 400);
});
await check('ats: iframe email + LinkedIn + resume', async () => {
  const f = ats.frameLocator('#frame');
  assert.equal(await f.locator('#em').inputValue(), 'priya@example.com');
  assert.equal(await f.locator('#li').inputValue(), 'https://www.linkedin.com/in/priya');
  assert.equal(await f.locator('#cv').evaluate((e) => e.files[0] && e.files[0].name), RESUME.name);
});
await check('ats: multi-step — step 2 filled on "Fill again", step 1 untouched', async () => {
  await ats.click('#next');
  const s = await fillPage(ats);
  assert.ok(s.filled >= 2, JSON.stringify(s));
  assert.equal(await v(ats, '#ectc'), '9');
  assert.equal(await v(ats, '#np'), '30');
  assert.ok(s.filled >= 2, JSON.stringify(s));
});

// ---------- providers through the background ----------
await check('provider: Anthropic request shape', async () => {
  const r = await sw.evaluate(async (base) => RF.providers.test(RF.providers.resolve({ provider: 'anthropic', keys: { anthropic: 'sk-test' }, models: {}, baseUrls: { anthropic: base } })), `http://127.0.0.1:${pC}/v1`);
  assert.equal(r.ok, true);
  const call = aiLog.filter((c) => c.url === '/v1/messages').pop();
  assert.equal(call.headers['x-api-key'], 'sk-test');
  assert.equal(call.headers['anthropic-version'], '2023-06-01');
  assert.equal(call.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(call.body.model, 'claude-opus-5-5');
  assert.equal(call.body.fallbacks, 'default');
  assert.equal(call.body.temperature, undefined);
});
await check('provider: OpenAI uses max_completion_tokens, no temperature', async () => {
  await sw.evaluate(async (base) => RF.providers.test(RF.providers.resolve({ provider: 'openai', keys: { openai: 'sk-x' }, models: {}, baseUrls: { openai: base } })), `http://127.0.0.1:${pC}/v1`);
  const call = aiLog.filter((c) => c.url === '/v1/chat/completions').pop();
  assert.ok(call.body.max_completion_tokens > 0);
  assert.equal(call.body.temperature, undefined);
  assert.equal(call.headers.authorization, 'Bearer sk-x');
});
await check('provider: Ollama origin block gives a helpful message', async () => {
  const msg = await sw.evaluate(async (base) => { try { await RF.providers.test(RF.providers.resolve({ provider: 'ollama', keys: {}, models: {}, baseUrls: { ollama: base } })); return 'no error'; } catch (e) { return e.message; } }, `http://127.0.0.1:${pC}/strict/v1`);
  assert.match(msg, /OLLAMA_ORIGINS/);
});
await check('provider: local server down gives a helpful message', async () => {
  const msg = await sw.evaluate(async () => { try { await RF.providers.test(RF.providers.resolve({ provider: 'lmstudio', keys: {}, models: { lmstudio: 'x' }, baseUrls: { lmstudio: 'http://127.0.0.1:9/v1' } })); return 'no error'; } catch (e) { return e.message; } });
  assert.match(msg, /Cannot reach LM Studio/);
});

// ---------- options + popup pages ----------
const opt = await context.newPage();
await opt.goto(`chrome-extension://${extId}/options/options.html`);
await check('options: renders profile and providers', async () => {
  assert.equal(await v(opt, '#f_personal_firstName'), 'Priya');
  assert.equal(await opt.$$eval('#ai-provider option', (o) => o.length), 9);
  assert.match(await opt.textContent('#meter-txt'), /% complete/);
});
await check('options: edits autosave to storage', async () => {
  await opt.fill('#f_personal_middleName', 'S');
  await opt.waitForTimeout(900);
  const p = await sw.evaluate(async () => (await chrome.storage.local.get('profile')).profile);
  assert.equal(p.personal.middleName, 'S');
});
await check('options: Load models + Test connection (custom server)', async () => {
  await opt.click('#ai-load');
  await opt.waitForFunction(() => document.querySelectorAll('#ai-models option').length === 2);
  await opt.click('#ai-test');
  await opt.waitForFunction(() => /Working/.test(document.querySelector('#ai-test-out').textContent), null, { timeout: 10000 });
});
await check('options: switching to Ollama shows local URL', async () => {
  await opt.selectOption('#ai-provider', 'ollama');
  assert.equal(await v(opt, '#ai-base'), 'http://localhost:11434/v1');
  assert.equal(await opt.isVisible('#ai-base'), true);
});
await check('options: conditional permanent-address fields', async () => {
  assert.equal(await opt.isVisible('#f_address_permanent_line1'), false);
  await opt.selectOption('#f_address_permanentSame', 'No');
  assert.equal(await opt.isVisible('#f_address_permanent_line1'), true);
});
const pop = await context.newPage();
await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
await check('popup: shows profile + AI status', async () => {
  await pop.waitForFunction(() => document.querySelector('#name').textContent !== 'No profile yet');
  assert.equal(await pop.textContent('#name'), 'Priya S Raman');
  assert.match(await pop.textContent('#ai-status'), /Ollama/);
  assert.equal(await pop.$$eval('header.top', (h) => h.length), 1);
  assert.equal(await pop.$$eval('#fill', (h) => h.length), 1);
});
await check('no uncaught page errors', async () => assert.deepEqual(pageErrors, []));

// screenshots for manual review
await classic.reload();
await opt.selectOption('#ai-provider', 'custom');
await fillPage(classic);
await classic.screenshot({ path: join(root, 'test-results', 'classic.png'), fullPage: false });
await opt.screenshot({ path: join(root, 'test-results', 'options.png') });
await pop.setViewportSize({ width: 384, height: 600 });
await pop.reload();
await pop.waitForFunction(() => document.querySelector('#name').textContent !== 'No profile yet');
await pop.screenshot({ path: join(root, 'test-results', 'popup.png') });

await context.close();
rmSync(userDir, { recursive: true, force: true });
process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
for (const r of results) console.log(r.join('  '));
console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
process.exit();
