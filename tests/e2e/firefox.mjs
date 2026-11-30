// Firefox end-to-end test: installs dist/firefox into real Firefox (WebDriver BiDi via
// puppeteer-core) and fills the fixture forms through the extension's own background page.
// Run: FIREFOX_BIN=/path/to/firefox npm run test:firefox
//   (get one with: npx @puppeteer/browsers install firefox@stable)
import puppeteer from 'puppeteer-core';
import http from 'node:http';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ext = join(root, 'dist', 'firefox');
const fixtures = join(root, 'tests', 'fixtures');
const bin = process.env.FIREFOX_BIN;
if (!bin) { console.error('Set FIREFOX_BIN to a Firefox executable (npx @puppeteer/browsers install firefox@stable).'); process.exit(2); }

const UUID = '6f1d3c1e-4b5a-4c3e-9e1a-2b7f00c0ffee';
function listen(server, host) { return new Promise((r) => server.listen(0, host, () => r(server.address().port))); }
const staticHandler = (req, res) => {
  const name = (req.url.split('?')[0].replace(/^\//, '') || 'classic.html').replace(/[^a-z0-9.\-]/gi, '');
  let buf;
  try { buf = readFileSync(join(fixtures, name)); } catch { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(buf);
};
const aiCalls = [];
const ai = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    aiCalls.push({ url: req.url, origin: req.headers.origin });
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.method === 'GET') return res.end(JSON.stringify({ data: [{ id: 'mock' }] }));
    const user = JSON.parse(body).messages.find((m) => m.role === 'user').content;
    const i = user.indexOf('Questions (JSON):\n');
    const answers = {};
    if (i !== -1) for (const q of JSON.parse(user.slice(i + 18))) if (/join/i.test(q.question)) answers[q.id] = 'Because I enjoy building backend systems.';
    res.end(JSON.stringify({ choices: [{ message: { content: i === -1 ? '{"ok":true}' : JSON.stringify({ answers }) } }] }));
  });
});
const pA = await listen(http.createServer(staticHandler), 'localhost');
const pB = await listen(http.createServer(staticHandler), '127.0.0.1');
const pC = await listen(ai, '127.0.0.1');

const results = [];
async function check(name, fn) {
  try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n').slice(0, 3).join(' ')]); }
}

const profileDir = mkdtempSync(join(tmpdir(), 'rf-firefox-'));
const browser = await puppeteer.launch({
  browser: 'firefox', executablePath: bin, headless: true, userDataDir: profileDir,
  extraPrefsFirefox: {
    'extensions.webextensions.uuids': JSON.stringify({ 'resumeflow@extension': UUID }),
    'extensions.originControls.grantByDefault': true
  }
});
await browser.installExtension(ext);
const extPage = await browser.newPage();
await extPage.goto(`moz-extension://${UUID}/options/options.html`);
await extPage.waitForSelector('#f_personal_firstName');

const PROFILE = {
  version: 3,
  personal: { firstName: 'Priya', lastName: 'Raman', gender: 'Female', dob: '1999-04-07', maritalStatus: 'Single', category: 'General' },
  contact: { email: 'priya@example.com', phone: '9876543210', linkedin: 'https://www.linkedin.com/in/priya' },
  address: { current: { line1: 'Flat 4, 12 MG Road', line2: 'Adyar', city: 'Chennai', state: 'Tamil Nadu', pin: '600020', country: 'India' }, permanentSame: 'Yes' },
  career: { status: 'Experienced', expYears: '2', expMonths: '6', currentCompany: 'Infosys', currentTitle: 'Systems Engineer', currentCtc: '6.5', expectedCtc: '9', noticeDays: '30', relocate: 'Yes', preferredLocations: 'Bengaluru, Chennai' },
  edu: { highest: 'Graduation', ug: { degree: 'B.E', branch: 'Computer Science', school: 'PSG College of Technology', year: '2022', cgpa: '8.4' }, hsc: { board: 'State Board', year: '2018', percentage: '91.2' }, ssc: { board: 'CBSE', year: '2016', percentage: '94' } },
  skills: { list: ['Java', 'Spring Boot', 'SQL'] },
  other: { howHeard: 'LinkedIn', bondOk: 'Yes' },
  experience: [{ company: 'Infosys', title: 'Systems Engineer', start: '2022-07', current: true }, { company: 'Zoho', title: 'Software Intern', start: '2021-12', end: '2022-05' }]
};
const SETTINGS = { ai: { provider: 'custom', keys: {}, models: { custom: 'mock' }, baseUrls: { custom: `http://127.0.0.1:${pC}/v1` } }, fill: { useAI: true, attachResume: true, showPanel: true }, ui: { theme: 'dark' } };
const RESUME = { name: 'resume.pdf', type: 'application/pdf', size: 10, dataUrl: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4').toString('base64') };

await check('firefox: host permission granted', async () => {
  assert.equal(await extPage.evaluate(() => browser.permissions.contains({ origins: ['<all_urls>'] })), true);
});
await extPage.evaluate(async (d) => { await browser.storage.local.clear(); await browser.storage.local.set(d); }, { profile: PROFILE, settings3: SETTINGS, answers: [], resumeFile: RESUME });

async function fill(page) {
  const url = page.url();
  return extPage.evaluate(async (u) => {
    const tabs = await browser.tabs.query({});
    const t = tabs.find((x) => x.url === u);
    return browser.runtime.sendMessage({ type: 'RF_FILL_TAB', tabId: t.id });
  }, url);
}
const v = (p, sel) => p.$eval(sel, (e) => e.value);

const classic = await browser.newPage();
await classic.goto(`http://localhost:${pA}/classic.html`);
await check('firefox classic: fill', async () => { const s = await fill(classic); assert.ok(!s.error, s.error); assert.ok(s.filled >= 24, JSON.stringify(s)); });
for (const [sel, want] of Object.entries({ '#fullname': 'Priya Raman', '#mobile': '9876543210', '#dob': '07/04/1999', '#cat': '1', '#state': 'TN', '#pin': '600020', '#x_pct': '94', '#cgpa': '8.4', '#exp_y': '2', '#exp_m': '6', '#cctc': '6-10 Lakhs', '#notice': '1 Month', '#ref': 'KEEP-ME', '#pwd': '' })) {
  await check(`firefox classic: ${sel} = ${want}`, async () => assert.equal(await v(classic, sel), want));
}
await check('firefox classic: resume attached', async () => assert.equal(await classic.$eval('#resume', (e) => e.files[0] && e.files[0].name), 'resume.pdf'));
await check('firefox classic: panel uses dark theme', async () => assert.equal(await classic.$eval('#resumeflow-ui-host', (h) => h.getAttribute('data-theme')), 'dark'));

const ats = await browser.newPage();
await ats.goto(`http://localhost:${pA}/ats.html?fp=${pB}`);
await new Promise((r) => setTimeout(r, 800));
await check('firefox ats: fill incl. iframe', async () => { const s = await fill(ats); assert.ok(s.filled >= 12, JSON.stringify(s)); });
await new Promise((r) => setTimeout(r, 500));
await check('firefox ats: controlled inputs kept', async () => assert.equal(await ats.evaluate(() => window.__state.firstName), 'Priya'));
await check('firefox ats: shadow DOM phone', async () => assert.equal(await ats.evaluate(() => document.querySelector('rf-text-field').shadowRoot.querySelector('input').value), '9876543210'));
await check('firefox ats: combobox + button dropdown', async () => {
  assert.equal(await ats.evaluate(() => window.__locPicked), 'Chennai');
  assert.equal(await ats.evaluate(() => window.__src), 'LinkedIn');
});
await check('firefox ats: AI answer via local server', async () => assert.match(await v(ats, '#why'), /backend systems/));
await check('firefox ats: cross-origin iframe filled', async () => {
  const frame = ats.frames().find((f) => f.url().includes('iframe.html'));
  assert.equal(await frame.$eval('#em', (e) => e.value), 'priya@example.com');
});
await check('firefox ats: AI request came from moz-extension origin', async () => assert.ok(aiCalls.some((c) => /^moz-extension:/.test(c.origin || '')), JSON.stringify(aiCalls.map((c) => c.origin))));

const wd = await browser.newPage();
await wd.goto(`http://localhost:${pA}/workday.html`);
await check('firefox workday: repeat blocks, split DOB, next step', async () => {
  const s = await fill(wd);
  assert.ok(s.filled >= 14, JSON.stringify(s));
  assert.equal(await v(wd, '[name=wc2]'), 'Zoho');
  assert.equal(await v(wd, '[name=dob_month]'), 'April');
  await wd.click('#next');
  await wd.waitForFunction(() => document.querySelector('#ctc').value === '9', { timeout: 8000 });
});

await check('firefox popup + settings render', async () => {
  const pop = await browser.newPage();
  await pop.goto(`moz-extension://${UUID}/popup/popup.html`);
  await pop.waitForFunction(() => document.querySelector('#name').textContent === 'Priya Raman');
  assert.equal(await pop.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  await extPage.reload();
  await extPage.waitForSelector('#apps-list table');
  assert.ok((await extPage.$$eval('#apps-list tbody tr', (r) => r.length)) >= 3);
  await pop.close();
});

await browser.close();
rmSync(profileDir, { recursive: true, force: true });
for (const r of results) console.log(r.join('  '));
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
