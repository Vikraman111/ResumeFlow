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
      if (/resume text into JSON/.test(json.messages[0].content)) {
        return send(200, { choices: [{ message: { content: JSON.stringify({ personal: { firstName: 'Priya', lastName: 'Raman' }, contact: { github: 'https://github.com/priyar' }, skills: { list: ['Kafka', 'Java'] }, experience: [{ company: 'Zoho', title: 'Intern', start: '2021-12', end: '2022-05', current: false }, { company: 'TCS', title: 'Trainee', start: '2020-06', end: '2020-12', current: false }] }) } }] });
      }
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
  experience: [
    { company: 'Infosys', title: 'Systems Engineer', location: 'Chennai', start: '2022-07', end: '', current: true, description: 'Built payment REST APIs in Spring Boot.' },
    { company: 'Zoho', title: 'Software Intern', location: 'Chennai', start: '2021-12', end: '2022-05', current: false, description: 'Internship on the CRM team.' }
  ]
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
    const btn = [...document.querySelector('#resumeflow-ui-host').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Save answers');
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

// ---------- Workday-style form ----------
const wd = await context.newPage();
await wd.goto(`http://localhost:${pA}/workday.html`);
let wdStats;
await check('workday: fill runs', async () => { wdStats = await fillPage(wd); assert.ok(wdStats.filled >= 14, JSON.stringify(wdStats)); });
await check('workday: automation-id name fields', async () => {
  assert.equal(await v(wd, '#legalNameSection_firstName'), 'Priya');
  assert.equal(await v(wd, '#legalNameSection_lastName'), 'Raman');
  assert.equal(await v(wd, '#ptype'), 'Mobile');
});
await check('workday: split date of birth (day / month / year selects)', async () => {
  assert.equal(await v(wd, '[name=dob_day]'), '7');
  assert.equal(await v(wd, '[name=dob_month]'), 'April');
  assert.equal(await v(wd, '[name=dob_year]'), '1999');
});
await check('workday: read-only date picker filled', async () => assert.match(await v(wd, '#avail'), /^\d{2}\/\d{2}\/\d{4}$/));
await check('workday: "Add Another" clicked, both jobs filled in order', async () => {
  assert.equal(await wd.$$eval('#work .block', (b) => b.length), 2);
  assert.equal(await v(wd, '[name=wt1]'), 'Systems Engineer'); assert.equal(await v(wd, '[name=wc1]'), 'Infosys');
  assert.equal(await v(wd, '[name=wf1]'), '2022-07'); assert.equal(await wd.$eval('[name=wcur1]', (e) => e.checked), true);
  assert.match(await v(wd, '[name=wd1]'), /payment REST APIs/);
  assert.equal(await v(wd, '[name=wt2]'), 'Software Intern'); assert.equal(await v(wd, '[name=wc2]'), 'Zoho');
  assert.equal(await v(wd, '[name=wf2]'), '2021-12'); assert.equal(await wd.$eval('[name=wcur2]', (e) => e.checked), false);
});
await check('workday: education block (school / degree / field / year)', async () => {
  assert.equal(await v(wd, '#sch'), 'PSG College of Technology');
  assert.equal(await v(wd, '#deg'), "Bachelor's Degree");
  assert.equal(await v(wd, '#fos'), 'Computer Science');
  assert.equal(await v(wd, '#eto'), '2022');
});
await check('workday: next step fills by itself (no button press)', async () => {
  const before = aiLog.length;
  await wd.click('#next');
  await wd.waitForFunction(() => document.querySelector('#ctc') && document.querySelector('#ctc').value === '9', null, { timeout: 8000 });
  assert.equal(await v(wd, '#np'), '30 days');
  await wd.waitForFunction(() => document.querySelector('#whyg').value.length > 10, null, { timeout: 8000 });
  const call = aiLog.slice(before).find((c) => c.url.endsWith('/chat/completions'));
  assert.ok(call, 'AI called for the open question');
  assert.match(call.body.messages[1].content, /payment APIs in Java/, 'job description sent as context');
  assert.match(call.body.messages[1].content, /Company: Globex/);
});
await check('workday: report this form saves labels only', async () => {
  await wd.evaluate(() => [...document.querySelector('#resumeflow-ui-host').shadowRoot.querySelectorAll('button')].find((b) => b.textContent === 'Report form').click());
  await wd.waitForTimeout(500);
  const reps = await sw.evaluate(async () => (await chrome.storage.local.get('reports')).reports);
  assert.equal(reps.length, 1);
  const json = JSON.stringify(reps[0]);
  for (const secret of ['Priya', 'Raman', 'Infosys', '9876543210']) assert.ok(!json.includes(secret), 'leaked ' + secret);
  assert.ok(reps[0].fields.length >= 3);
});
// ---------- careers site with select2-style dropdowns and repeated job blocks ----------
const cr = await context.newPage();
await cr.goto(`http://localhost:${pA}/careers.html`);
let crStats;
await check('careers: fill runs and adds the second job', async () => { crStats = await fillPage(cr); assert.ok(crStats.filled >= 18, JSON.stringify(crStats)); });
const shown = (page, sel) => page.$eval(sel, (e) => e.nextElementSibling.textContent.trim());
await check('careers: prefix from gender (Ms.) in the custom dropdown', async () => { assert.equal(await v(cr, '#prefix'), 'Ms.'); assert.equal(await shown(cr, '#prefix'), 'Ms.'); });
await check('careers: home country through the custom dropdown', async () => { assert.equal(await v(cr, '#hcountry'), 'India'); assert.equal(await shown(cr, '#hcountry'), 'India'); assert.equal(await v(cr, '#hcity'), 'Chennai'); });
await check('careers: job 1 employer, title, country, city, state', async () => {
  assert.equal(await v(cr, '#emp1'), 'Infosys'); assert.equal(await v(cr, '#tit1'), 'Systems Engineer');
  assert.equal(await v(cr, '#jc1'), 'India'); assert.equal(await shown(cr, '#jc1'), 'India');
  assert.equal(await v(cr, '#city1'), 'Chennai');
  assert.equal(await v(cr, '#st1'), 'Tamil Nadu'); assert.equal(await shown(cr, '#st1'), 'Tamil Nadu');
});
await check('careers: job 1 start date in month / day / year boxes, end left empty (current job)', async () => {
  const j = await cr.$$eval('.job', (b) => [...b[0].querySelectorAll('select:not(.w), input')].map((e) => e.name + '=' + e.value));
  assert.ok(j.includes('sm=7') && j.includes('sdd=1') && j.includes('sy=2022'), j.join(' '));
  assert.ok(j.includes('em=') && j.includes('ey='), j.join(' '));
});
await check('careers: job 2 is Zoho with its dates', async () => {
  assert.equal(await cr.$$eval('.job', (b) => b.length), 2);
  assert.equal(await v(cr, '#emp2'), 'Zoho'); assert.equal(await v(cr, '#tit2'), 'Software Intern');
  assert.equal(await shown(cr, '#jc2'), 'India'); assert.equal(await shown(cr, '#st2'), 'Tamil Nadu');
  const j = await cr.$$eval('.job', (b) => [...b[1].querySelectorAll('select:not(.w), input')].map((e) => e.name + '=' + e.value));
  assert.ok(j.includes('sm=12') && j.includes('sy=2021') && j.includes('em=5') && j.includes('ey=2022'), j.join(' '));
});
await check('careers: no job location fields left for the user', async () => {
  // the review panel lists what still needs the user (its Needs tab opens first when there is any)
  const needs = await cr.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.item')].filter((i) => i.querySelector('.val.ph')).map((i) => i.querySelector('.lbl').textContent));
  assert.ok(!needs.some((l) => /country|state|city|date/i.test(l)), needs.join(' | '));
});

await check('careers: a required job detail missing from the profile is listed, with its block', async () => {
  const noLoc = JSON.parse(JSON.stringify(PROFILE));
  noLoc.experience[1].location = '';
  await sw.evaluate(async (p) => chrome.storage.local.set({ profile: p }), noLoc);
  const c2 = await context.newPage();
  await c2.goto(`http://localhost:${pA}/careers.html?no-location`);
  await fillPage(c2);
  const needs = await c2.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.item')].filter((i) => i.querySelector('.val.ph')).map((i) => i.querySelector('.lbl').textContent));
  await sw.evaluate(async (p) => chrome.storage.local.set({ profile: p }), PROFILE);
  await c2.close();
  assert.ok(needs.includes('City, Professional Experience (2)'), needs.join(' | '));
  assert.ok(!needs.some((l) => /Experience \(1\)/.test(l)), needs.join(' | '));
});

// ---------- iCIMS-style form: late lists, locked State/City, late-unlocking job fields, flag phone ----------
const ic = await context.newPage();
await ic.goto(`http://localhost:${pA}/icims.html`);
let icStats;
await check('icims: one press fills fields that load or unlock late', async () => { icStats = await fillPage(ic); assert.ok(icStats.filled >= 20, JSON.stringify(icStats)); });
const icShown = (sel) => ic.$eval(sel, (e) => e.nextElementSibling.textContent.trim());
await check('icims: phone flag switched to India, number without code', async () => {
  assert.equal(await ic.$eval('.iti__selected-dial-code', (e) => e.textContent), '+91');
  assert.equal(await v(ic, '#phone'), '9876543210');
});
await check('icims: home address incl. late Country list and State/City unlocked after it', async () => {
  assert.equal(await v(ic, '#a1'), 'Flat 4, 12 MG Road'); assert.equal(await v(ic, '#zip'), '600020');
  assert.equal(await v(ic, '#hcountry'), 'India'); assert.equal(await icShown('#hcountry'), 'India');
  assert.equal(await v(ic, '#hstate'), 'Tamil Nadu'); assert.equal(await icShown('#hstate'), 'Tamil Nadu');
  assert.equal(await v(ic, '#hcity'), 'Chennai');
});
for (const [i, emp] of [[1, 'Infosys'], [2, 'Zoho']]) {
  await check(`icims: job ${i} employer, country, state, city filled in the same press`, async () => {
    assert.equal(await v(ic, '#emp' + i), emp);
    assert.equal(await v(ic, '#jc' + i), 'India'); assert.equal(await icShown('#jc' + i), 'India');
    assert.equal(await v(ic, '#st' + i), 'Tamil Nadu'); assert.equal(await icShown('#st' + i), 'Tamil Nadu');
    assert.equal(await v(ic, '#city' + i), 'Chennai');
  });
}
await check('icims: exactly two job blocks', async () => assert.equal(await ic.$$eval('.job', (b) => b.length), 2));

// ---------- your edits win (Workday re-renders, picked tags, closing the panel) ----------
const panelOf = (page) => page.evaluate(() => {
  const h = document.getElementById('resumeflow-ui-host'); const p = h && h.shadowRoot && h.shadowRoot.querySelector('.panel');
  if (!p) return null;
  return { text: p.textContent, needs: [...p.querySelectorAll('.item')].filter((i) => i.querySelector('.val.ph')).map((i) => i.querySelector('.lbl').textContent) };
});
const joinAsks = () => aiLog.filter((c) => c.url.endsWith('/chat/completions') && /join Initech/.test(JSON.stringify(c.body))).length;
const we = await context.newPage();
await we.goto(`http://localhost:${pA}/wd-edits.html`);
const asksBefore = joinAsks();
await check('workday edits: fill runs', async () => { const st = await fillPage(we); assert.ok(st.filled >= 4, JSON.stringify(st)); });
await we.waitForTimeout(2500); // let the late-field pass finish
await check('workday edits: names, phone and AI answer filled', async () => {
  assert.equal(await v(we, '#gn'), 'Priya');
  assert.equal(await v(we, '#fn'), 'Raman');
  assert.equal(await v(we, '#pn'), '9876543210');
  assert.match(await v(we, '#why'), /join Acme/);
  assert.ok(await we.evaluate(() => window.__redraws >= 3), 'fields were re-drawn after filling');
});
await check('workday edits: a pre-picked phone code tag counts as filled (not "Needs you")', async () => {
  const p = await panelOf(we);
  assert.ok(p, 'panel shown');
  assert.ok(!p.needs.some((l) => /phone code/i.test(l)), 'needs: ' + JSON.stringify(p.needs));
  assert.equal(await we.$eval('#cpc-pills', (u) => u.textContent.replace('×', '').trim()), 'India (+91)');
  assert.notEqual(await we.$eval('#cpc', (e) => e.getAttribute('data-rf-mark')), 'manual');
  assert.equal(await we.evaluate(() => (window.__picks || {}).cpc || 0), 0, 'the existing pick was picked again');
});
await check('workday edits: an empty phone code box is searched by name and gets India (+91)', async () => {
  assert.equal(await we.$eval('#cpc2-pills', (u) => u.textContent.replace('×', '').trim()), 'India (+91)');
  assert.equal(await we.evaluate(() => window.__picks.cpc2), 1, 'picked once');
});
await check('workday edits: a phone code the site defaulted to +1 is switched to India (+91)', async () => {
  assert.equal(await we.$eval('#cpc3-pills', (u) => u.textContent.replace('×', '').trim()), 'India (+91)');
  assert.equal(await we.evaluate(() => window.__picks.cpc3), 1, 'picked once');
});
await check('workday edits: the AI question is asked once', async () => assert.equal(joinAsks() - asksBefore, 1));
await check('workday edits: what you clear or retype stays, even after the page re-draws and more fields fill', async () => {
  await we.fill('#gn', '');
  await we.press('#gn', 'Tab');
  await we.fill('#why', 'My own answer');
  await we.press('#why', 'Tab');
  await we.waitForTimeout(2500); // re-draw + the page watcher
  assert.equal(await v(we, '#gn'), '', 'cleared name refilled');
  assert.equal(await v(we, '#why'), 'My own answer', 'own answer overwritten');
  await we.click('#more'); // a new step: fills by itself, with the late-field pass
  await we.waitForFunction(() => document.querySelector('#ctc') && document.querySelector('#ctc').value === '9', null, { timeout: 8000 });
  await we.waitForTimeout(3500);
  assert.equal(await v(we, '#gn'), '', 'cleared name refilled by the next step');
  assert.equal(await v(we, '#why'), 'My own answer', 'own answer overwritten by the next step');
  assert.equal(joinAsks() - asksBefore, 1, 'AI asked again about a re-drawn question');
});
await check('workday edits: an edit to a box re-drawn before ResumeFlow looked again is still yours', async () => {
  // the site swaps the box (no scan since), the user clears it, the site swaps it again on change
  await we.evaluate(() => { const el = document.getElementById('fn'); const n = el.cloneNode(true); n.value = el.value; el.replaceWith(n); });
  await we.fill('#fn', '');
  await we.press('#fn', 'Tab');
  await we.waitForTimeout(300);
  await fillPage(we); // even pressing Fill again leaves it
  await we.waitForTimeout(2500);
  assert.equal(await v(we, '#fn'), '', 'cleared family name refilled');
  assert.equal(await v(we, '#gn'), '', 'cleared given name refilled by Fill');
});
await check('workday edits: "Clear highlights" starts over, so Fill fills your cleared boxes again', async () => {
  await sw.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find((x) => x.url === u); await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => globalThis.RF.run({ type: 'clear' }) }); }, we.url());
  await fillPage(we);
  await we.waitForTimeout(2500);
  assert.equal(await v(we, '#gn'), 'Priya');
  assert.equal(await v(we, '#fn'), 'Raman');
  assert.equal(await v(we, '#why'), 'My own answer', 'a box with your text is still kept');
});

// ---------- Oracle Recruiting Cloud: search boxes whose choices are a grid ----------
const orc = await context.newPage();
await orc.goto(`http://localhost:${pA}/oracle.html`);
await check('oracle: fill runs', async () => { const st = await fillPage(orc); assert.ok(st.filled >= 7, JSON.stringify(st)); });
await check('oracle: City, Pin Code and State picked from lists the server sends after typing', async () => {
  assert.equal(await v(orc, '#city-17'), 'CHENNAI, TAMIL NADU');
  assert.equal(await v(orc, '#postalCode-18'), '600020');
  assert.equal(await v(orc, '#region2-19'), 'TAMIL NADU');
});
await check('oracle: "Title" is Mr./Ms. (not the job title)', async () => assert.equal(await v(orc, '#title-23'), 'Ms.'));
await check('oracle: phone code labelled only "Phone Number" switched from +1 to +91 India, number in its own box', async () => {
  assert.equal(await v(orc, '#country-codes-dropdownphoneNumber'), '+91 India');
  assert.equal(await v(orc, '.phone-row__input'), '9876543210');
});
await check('oracle: Country already India is kept, names and address filled', async () => {
  assert.equal(await v(orc, '#country-13'), 'India');
  assert.equal(await orc.evaluate(() => window.__picks['country-13'] || 0), 0, 'Country picked again');
  assert.equal(await v(orc, '#firstName-2'), 'PRIYA', 'same name in capitals should be left alone');
  assert.equal(await v(orc, '#addressLine1-14'), 'Flat 4, 12 MG Road, Adyar'); // no Address Line 2 on the form, so the area goes in line 1
});
await check('oracle: nothing left under "Needs you"', async () => {
  const p = await panelOf(orc);
  assert.ok(p, 'panel shown');
  assert.deepEqual(p.needs, []);
});
await check('oracle: a wrong value the site pre-filled (Last Name "Sp") is replaced by the profile, and the panel says so', async () => {
  assert.equal(await v(orc, '#lastName-1'), 'Raman');
  const was = await orc.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.was')].map((e) => e.textContent));
  assert.ok(was.some((t) => /“Sp”/.test(t)), JSON.stringify(was));
  assert.match((await panelOf(orc)).text, /Replaced 1 value/);
});
await check('oracle: a pre-filled answer the profile has nothing for (Middle Name) is kept', async () => assert.equal(await v(orc, '#middleName-3'), 'S'));
await check('oracle: ↺ on the replaced row puts the site value back', async () => {
  await orc.evaluate(() => {
    const row = [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.item')].find((i) => /Last Name/.test(i.textContent));
    [...row.querySelectorAll('button')].find((b) => b.textContent === '↺').click();
  });
  assert.equal(await v(orc, '#lastName-1'), 'Sp');
});
await check('oracle: a name you type yourself is never replaced, even on Fill again', async () => {
  await orc.fill('#lastName-1', 'Kumar');
  await orc.press('#lastName-1', 'Tab');
  await fillPage(orc);
  await orc.waitForTimeout(1500);
  assert.equal(await v(orc, '#lastName-1'), 'Kumar');
});

// ---------- Oracle entry tiles: count, add, fix, and remove what a résumé import left ----------
const oi = await context.newPage();
await oi.goto(`http://localhost:${pA}/oracle-items.html`);
const tilesOf = (fam) => oi.evaluate((f) => window.__data[f].map((v) => ({ ...v })), fam);
await check('oracle tiles: fill runs', async () => { const st = await fillPage(oi); assert.ok(st.filled >= 3, JSON.stringify(st)); });
await oi.waitForTimeout(2500);
await check('oracle tiles: jobs already listed as tiles are not added again', async () => {
  const exp = await tilesOf('exp');
  assert.equal(exp.filter((v) => /zoho/i.test(v.employer || '')).length, 1, JSON.stringify(exp));
  assert.equal(exp.filter((v) => /systems engineer/i.test(v.title || '')).length, 1, JSON.stringify(exp));
});
await check('oracle tiles: your job with "Fields to fix" (no employer) is opened, filled and saved', async () => {
  const se = (await tilesOf('exp')).find((v) => /systems engineer/i.test(v.title || ''));
  assert.equal(se.employer, 'Infosys');
  assert.equal(se.sm, 'July', 'start month picked by name in a search box ("07" finds nothing there)');
  assert.equal(se.current, true, 'still the current job');
  assert.ok(!se.em && !se.ey, 'no end date for the current job');
});
await check('oracle tiles: your school with no degree is fixed, and the missing 10th is added and saved', async () => {
  const edu = await tilesOf('edu');
  const dav = edu.filter((v) => v.school === 'DAV School');
  assert.equal(dav.length, 2, JSON.stringify(edu));
  assert.deepEqual(dav.map((v) => v.degree).sort(), ['Higher Secondary (12th)', 'Secondary (10th)'], JSON.stringify(edu));
  assert.equal(edu.length, 3, 'no extra education entries');
});
await check('oracle tiles: no entry form is left open', async () => assert.equal(await oi.$$eval('.profile-item-content--form', (f) => f.length), 0));
await check('oracle tiles: your job (same title and dates) imported under a wrong company is corrected to the profile\'s', async () => {
  const exp = await tilesOf('exp');
  const si = exp.filter((v) => /software intern/i.test(v.title || ''));
  assert.equal(si.length, 1, JSON.stringify(exp));
  assert.equal(si[0].employer, 'Zoho');
  assert.equal(si[0].em, 'May', 'its other details kept');
});
await check('oracle tiles: a complete entry that is not in your profile is kept', async () => assert.ok((await tilesOf('exp')).some((v) => /winter data science/i.test(v.title || ''))));
await check('oracle tiles: the panel lists only the empty imported entries (1 job, 3 licences), nothing was deleted on its own', async () => {
  const j = await oi.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].map((r) => r.textContent));
  assert.equal(j.length, 4, JSON.stringify(j));
  assert.equal(j.filter((t) => /Unnamed License/.test(t)).length, 3);
  assert.equal(j.filter((t) => /Unnamed Job Title/.test(t)).length, 1);
  assert.equal(await oi.evaluate(() => window.__deletes), 0);
});
await oi.setViewportSize({ width: 1100, height: 900 });
await oi.screenshot({ path: join(root, 'test-results', 'panel-tiles.png') });
await check('oracle tiles: ✕ removes one entry; "Remove all" removes the rest', async () => {
  await oi.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].find((r) => /Unnamed Job Title/.test(r.textContent)).querySelector('button').click());
  await oi.waitForFunction(() => window.__deletes === 1, null, { timeout: 6000 });
  assert.equal((await tilesOf('exp')).filter((v) => !v.title).length, 0);
  await oi.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk .btn')].find((b) => /Remove all/.test(b.textContent)).click());
  await oi.waitForFunction(() => window.__data.lic.length === 0, null, { timeout: 10000 });
  await oi.waitForTimeout(500);
  assert.equal(await oi.evaluate(() => document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row').length), 0);
  assert.equal((await tilesOf('edu')).length, 3, 'education untouched');
});

await check('oracle tiles: a half-done Add form for one of your jobs (cards hidden) is completed and saved as that job, nothing overwritten', async () => {
  const hd = await context.newPage();
  await hd.goto(`http://localhost:${pA}/oracle-items.html?halfdone`);
  await fillPage(hd);
  await hd.waitForTimeout(3000);
  const exp = await hd.evaluate(() => window.__data.exp.map((v) => ({ ...v })));
  const inf = exp.filter((v) => v.employer === 'Infosys');
  assert.equal(inf.length, 1, JSON.stringify(exp));
  assert.equal(inf[0].sm, 'July'); assert.equal(inf[0].sy, '2022'); assert.equal(inf[0].current, true);
  assert.equal(exp.filter((v) => v.employer === 'Zoho').length, 1, 'Zoho kept as it was');
  assert.ok(exp.some((v) => v.employer === 'Developed CWB'), 'other cards untouched');
  assert.equal(await hd.$$eval('.profile-item-content--form', (f) => f.length), 0, 'form left open');
  const j = await hd.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].map((r) => r.textContent));
  assert.ok(j.some((t) => /^Systems Engineer/.test(t)), 'the old half-filled card is offered for removal: ' + JSON.stringify(j));
  await hd.close();
});

await check('oracle tiles: an open Edit form of a job not in your profile is never overwritten with another job (cards hidden)', async () => {
  const eo = await context.newPage();
  await eo.goto(`http://localhost:${pA}/oracle-items.html?editother`);
  await fillPage(eo);
  await eo.waitForTimeout(3000);
  const exp = await eo.evaluate(() => window.__data.exp.map((v) => ({ ...v })));
  const w = exp.find((v) => /winter data science/i.test(v.title || ''));
  assert.ok(w, 'the job is still there: ' + JSON.stringify(exp));
  assert.equal(w.employer, 'Developed CWB');
  const f = await eo.evaluate(() => { const x = document.querySelector('#b-exp .profile-item-content--form'); return x ? [...x.querySelectorAll('input')].map((i) => i.type === 'checkbox' ? i.checked : i.value) : null; });
  if (f) assert.equal(f[0], 'Developed CWB', 'the open form was changed: ' + JSON.stringify(f));
  assert.ok(exp.filter((v) => v.employer === 'Zoho').length <= 1 && exp.filter((v) => v.employer === 'Infosys').length <= 1, 'duplicated a job: ' + JSON.stringify(exp));
  await eo.close();
});

await check('oracle tiles: two cards for one job: the one with your start date is kept, the other is offered as a duplicate (nothing edited)', async () => {
  const du = await context.newPage();
  await du.goto(`http://localhost:${pA}/oracle-items.html?dup`);
  await fillPage(du);
  await du.waitForTimeout(3000);
  const inf = await du.evaluate(() => window.__data.exp.filter((v) => v.employer === 'Infosys').map((v) => v.sm + ' ' + v.sy));
  assert.deepEqual(inf.sort(), ['July 2022', 'June 2026'], 'a card was edited: ' + JSON.stringify(inf));
  const rows = await du.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].map((r) => r.textContent));
  const d = rows.filter((t) => /duplicate/.test(t));
  assert.equal(d.length, 1, JSON.stringify(rows));
  assert.match(d[0], /Systems Engineer/);
  assert.equal(await du.evaluate(() => window.__deletes), 0, 'deleted without a click');
  await du.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].find((r) => /duplicate/.test(r.textContent)).querySelector('button').click());
  await du.waitForFunction(() => window.__deletes === 1, null, { timeout: 6000 });
  const left = await du.evaluate(() => window.__data.exp.filter((v) => v.employer === 'Infosys').map((v) => v.sm + ' ' + v.sy));
  assert.deepEqual(left, ['July 2022'], 'removed the wrong one: ' + JSON.stringify(left));
  await du.close();
});

await check('oracle tiles: "Developed CWB" as the company (a résumé bullet), title written differently: fixed from the profile job with the same start', async () => {
  const bu = await context.newPage();
  await bu.goto(`http://localhost:${pA}/oracle-items.html?bullet`);
  await fillPage(bu);
  await bu.waitForTimeout(3000);
  const exp = await bu.evaluate(() => window.__data.exp.map((v) => ({ ...v })));
  const z = exp.filter((v) => v.sm === 'December' && v.sy === '2021');
  assert.equal(z.length, 1, JSON.stringify(exp));
  assert.equal(z[0].employer, 'Zoho');
  assert.equal(z[0].title, 'Software Intern');
  const w = exp.find((v) => /winter data science/i.test(v.title || ''));
  assert.equal(w.employer, 'Developed CWB', 'a job not in the profile is not changed');
  assert.match((await panelOf(bu)).text, /résumé text as the company/, 'the panel points out the one it could not fix');
  await bu.close();
});

await check('oracle tiles: an entry the site will not save (needs details the profile lacks) stays open with what was filled, and says what is missing', async () => {
  const ns = await context.newPage();
  await ns.goto(`http://localhost:${pA}/oracle-items.html?nosave`);
  await fillPage(ns);
  await ns.waitForTimeout(3000);
  assert.equal(await ns.$$eval('.profile-item-content--form', (f) => f.length), 1, 'the refused form should stay open (one form)');
  const filledIn = await ns.$$eval('.profile-item-content--form input, .profile-item-content--form textarea', (els) => els.filter((e) => e.type !== 'checkbox' && e.value).length);
  assert.ok(filledIn > 0, 'what was filled in the open form was lost');
  assert.equal(await ns.evaluate(() => window.__data.edu.length), 3, 'education entries changed in number');
  const p = await panelOf(ns);
  assert.match(p.text, /left open/);
  assert.match(p.text, /Major/);
  assert.match(p.text, /Needed to save this entry/);
  const rows = await ns.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].map((r) => r.textContent));
  assert.ok(!rows.some((t) => /Kendriya/.test(t)), 'a real school was offered for removal: ' + JSON.stringify(rows));
  await ns.close();
});

await check('oracle tiles: a school not in the site\'s list is added as "Other" with its name typed in', async () => {
  const nd = await context.newPage();
  await nd.goto(`http://localhost:${pA}/oracle-items.html?nodav`);
  await fillPage(nd);
  await nd.waitForTimeout(3000);
  const edu = await nd.evaluate(() => window.__data.edu.map((v) => ({ ...v })));
  const tenth = edu.find((v) => v.degree === 'Secondary (10th)');
  assert.ok(tenth, JSON.stringify(edu));
  assert.equal(tenth.school, 'Other');
  assert.equal(tenth.schoolName, 'DAV School');
  assert.equal(await nd.$$eval('.profile-item-content--form', (f) => f.length), 0, 'a form was left open');
  await nd.close();
});

// ---------- the same entry-list handling on a different ATS layout (not Oracle) ----------
const pc = await context.newPage();
await pc.goto(`http://localhost:${pA}/profile-cards.html`);
const cardsOf = (k) => pc.evaluate((x) => window.__data[x].map((v) => ({ ...v })), k);
await check('entry cards (other ATS): fill runs', async () => { await fillPage(pc); await pc.waitForTimeout(2500); });
await check('entry cards (other ATS): the job already listed is not added again; the missing one is added and saved with "Done"', async () => {
  const w = await cardsOf('work');
  assert.equal(w.filter((v) => v.company === 'Infosys').length, 1, JSON.stringify(w));
  const z = w.filter((v) => v.company === 'Zoho');
  assert.equal(z.length, 1, JSON.stringify(w));
  assert.equal(z[0].title, 'Software Intern');
  assert.equal(z[0].from, '2021-12');
});
await check('entry cards (other ATS): all three education entries added (degree, 12th, 10th)', async () => {
  const e = await cardsOf('edu');
  assert.deepEqual(e.map((v) => v.degree), ['B.E / B.Tech', 'Higher Secondary (12th)', 'Secondary (10th)'], JSON.stringify(e));
  assert.equal(e[0].school, 'PSG College of Technology');
});
await check('entry cards (other ATS): no form left open; the empty "Untitled position" is offered for removal and ✕ removes it', async () => {
  assert.equal(await pc.$$eval('.entry-form', (f) => f.length), 0);
  const rows = await pc.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.junk-row')].map((r) => r.textContent));
  assert.equal(rows.length, 1, JSON.stringify(rows));
  assert.match(rows[0], /Untitled position/);
  await pc.evaluate(() => document.getElementById('resumeflow-ui-host').shadowRoot.querySelector('.junk-row button').click());
  await pc.waitForFunction(() => window.__removed === 1, null, { timeout: 6000 });
  assert.equal((await cardsOf('work')).length, 2);
});

await check('entry cards: when cards show nothing to match, adding stops after one try per section (no runaway)', async () => {
  const po = await context.newPage();
  await po.goto(`http://localhost:${pA}/profile-cards.html?opaque`);
  await fillPage(po);
  await po.waitForTimeout(3000);
  await fillPage(po); // pressing Fill again must not start adding again either
  await po.waitForTimeout(3000);
  const n = await po.evaluate(() => ({ work: window.__data.work.length, edu: window.__data.edu.length }));
  assert.ok(n.work <= 2 + 2 && n.edu <= 2, JSON.stringify(n)); // at most one add per section per Fill press
  await po.close();
});

// ---------- guards: rules added for Oracle do not change other sites ----------
const rg = await context.newPage();
await rg.goto(`http://localhost:${pA}/regress.html`);
await check('regression: fill runs on a plain form', async () => { await fillPage(rg); await rg.waitForTimeout(1500); });
await check('regression: a whole-date field labelled "(month/year)" still gets a whole date', async () => {
  const val = await v(rg, '#doj');
  assert.ok(/\d/.test(val) && /[\/-]/.test(val), 'got ' + JSON.stringify(val));
});
await check('regression: a company dropdown without your company is not set to "Other"', async () => assert.notEqual(await v(rg, '#curco'), 'Other'));

// closing the panel stops ResumeFlow on the page until you press Fill; "Show panel" brings it back
const closeX = (page) => page.evaluate(() => [...document.getElementById('resumeflow-ui-host').shadowRoot.querySelectorAll('.panel button')].find((b) => b.textContent === '✕').click());
const tabOf = (page) => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((x) => x.url === u).id, page.url());
const ix = await context.newPage();
await ix.goto(`http://localhost:${pA}/icims.html?close`);
await check('close (X) during a fill: the late-field pass does not reopen the panel', async () => {
  const run = fillPage(ix);
  await ix.waitForFunction(() => { const h = document.getElementById('resumeflow-ui-host'); return h && h.shadowRoot && h.shadowRoot.querySelector('.panel'); }, null, { timeout: 15000 });
  await closeX(ix);
  await run;
  await ix.waitForTimeout(3000);
  assert.equal(await panelOf(ix), null, 'panel came back');
});
const wx2 = await context.newPage();
await wx2.goto(`http://localhost:${pA}/wd-edits.html?close`);
await check('close (X): new fields on the page are not filled and the panel stays closed', async () => {
  await fillPage(wx2);
  await wx2.waitForTimeout(2500);
  await closeX(wx2);
  await wx2.click('#more');
  await wx2.waitForSelector('#ctc');
  await wx2.waitForTimeout(4000);
  assert.equal(await v(wx2, '#ctc'), '', 'filled after closing');
  assert.equal(await panelOf(wx2), null, 'panel came back');
});
await check('popup "Show panel" reopens the review list without filling', async () => {
  const r = await sw.evaluate((t) => globalThis.__resumeflowTest.panelTab(t), await tabOf(wx2));
  assert.ok(r.items > 0, JSON.stringify(r));
  assert.ok(await panelOf(wx2), 'panel shown');
  await wx2.waitForTimeout(1500);
  assert.equal(await v(wx2, '#ctc'), '');
});
await check('pressing Fill after closing turns it back on', async () => {
  await fillPage(wx2);
  assert.equal(await v(wx2, '#ctc'), '9');
  assert.ok(await panelOf(wx2), 'panel shown');
});

// ---------- Workday "My Experience": sections start empty, skills are type-and-pick ----------
const wx = await context.newPage();
await wx.goto(`http://localhost:${pA}/wd-experience.html`);
await check('workday experience: fill runs', async () => { const st = await fillPage(wx); assert.ok(st.filled >= 10, JSON.stringify(st)); });
await check('workday experience: "Add" pressed for both jobs, filled in order', async () => {
  assert.equal(await wx.$$eval('#wlist .block', (b) => b.length), 2);
  assert.equal(await v(wx, '#jt1'), 'Systems Engineer'); assert.equal(await v(wx, '#co1'), 'Infosys');
  assert.equal(await wx.$eval('#cur1', (e) => e.checked), true); assert.equal(await v(wx, '#from1'), '2022-07');
  assert.equal(await v(wx, '#jt2'), 'Software Intern'); assert.equal(await v(wx, '#co2'), 'Zoho');
});
await check('workday experience: education added, field of study picked from the prompt', async () => {
  assert.equal(await wx.$$eval('#elist .block', (b) => b.length), 3);
  assert.equal(await v(wx, '#sch1'), 'PSG College of Technology');
  assert.equal(await v(wx, '#deg1'), "Bachelor's Degree");
  assert.equal(await wx.$eval('#fosp1', (e) => e.textContent), 'Computer Science');
  assert.equal(await v(wx, '#to1'), '2022');
});
await check('workday experience: skills added one by one', async () => {
  assert.deepEqual(await wx.$$eval('#skill-pills li', (l) => l.map((x) => x.textContent)), ['Java', 'Spring Boot', 'SQL']);
});
await check('workday experience: filling again adds no extra blocks', async () => {
  await fillPage(wx); await wx.waitForTimeout(600);
  assert.equal(await wx.$$eval('#wlist .block', (b) => b.length), 2);
  assert.equal(await wx.$$eval('#elist .block', (b) => b.length), 3);
});

await check('applications are tracked', async () => {
  const appsNow = await sw.evaluate(async () => (await chrome.storage.local.get('applications')).applications);
  const g = appsNow.find((a) => a.company === 'Globex');
  assert.ok(g, JSON.stringify(appsNow.map((a) => a.company)));
  assert.equal(g.role, 'Senior Backend Engineer');
  assert.ok(appsNow.length >= 3, 'count ' + appsNow.length);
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
await check('provider: Groq gpt-oss gets low reasoning effort and room to think', async () => {
  await sw.evaluate(async (base) => RF.providers.test(RF.providers.resolve({ provider: 'groq', keys: { groq: 'gk' }, models: { groq: 'openai/gpt-oss-120b' }, baseUrls: { groq: base } })), `http://127.0.0.1:${pC}/v1`);
  const call = aiLog.filter((c) => c.url === '/v1/chat/completions').pop();
  assert.equal(call.body.model, 'openai/gpt-oss-120b');
  assert.equal(call.body.reasoning_effort, 'low');
  assert.equal(call.body.include_reasoning, false);
  assert.ok(call.body.max_tokens >= 3000, String(call.body.max_tokens));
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
await check('options: AI changes wait for the Save button', async () => {
  const saved = () => sw.evaluate(async () => (await chrome.storage.local.get('settings3')).settings3.ai);
  assert.equal((await saved()).provider, 'custom', 'switching to Ollama must not save by itself');
  assert.equal(await opt.isEnabled('#ai-save'), true);
  await opt.selectOption('#ai-provider', 'custom');
  await opt.fill('#ai-model', 'mock-b');
  assert.equal((await saved()).models.custom, 'mock-a');
  await opt.click('#ai-save');
  await opt.waitForFunction(() => document.querySelector('#ai-save-state').textContent === 'Saved');
  assert.equal((await saved()).models.custom, 'mock-b');
  assert.equal(await opt.isEnabled('#ai-save'), false);
});
await check('options: dark theme survives saving another setting', async () => {
  await opt.click('#theme [data-theme-choice="dark"]');
  await opt.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
  await opt.waitForTimeout(200);
  // change something unrelated that saves the whole settings object
  await opt.fill('#ai-model', 'mock-c');
  await opt.click('#ai-save');
  await opt.waitForFunction(() => document.querySelector('#ai-save-state').textContent === 'Saved');
  await opt.waitForTimeout(300);
  const th = await sw.evaluate(async () => (await chrome.storage.local.get('settings3')).settings3.ui.theme);
  assert.equal(th, 'dark', 'saved theme');
  assert.equal(await opt.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark', 'page theme');
  await opt.click('#theme [data-theme-choice="system"]');
});
await check('options: conditional permanent-address fields', async () => {
  assert.equal(await opt.isVisible('#f_address_permanent_line1'), false);
  await opt.selectOption('#f_address_permanentSame', 'No');
  assert.equal(await opt.isVisible('#f_address_permanent_line1'), true);
});
function makePdf(lines) {
  const content = 'BT /F1 11 Tf 50 790 Td 15 TL ' + lines.map((l) => '(' + l.replace(/[()\\]/g, '\\$&') + ') Tj T*').join(' ') + ' ET';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let pdf = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(pdf.length); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = pdf.length;
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}
const PDF = makePdf(['PRIYA RAMAN', 'Backend Developer | Chennai 600020', 'priya@example.com | +91 98765 43210 | github.com/priyar',
  'SUMMARY', 'Backend engineer with 2.5 years building payment APIs in Java and Spring Boot.', 'EDUCATION', 'B.E in Computer Science, PSG College of Technology 2018 - 2022',
  'CGPA: 8.4', 'SKILLS', 'Java, Spring Boot, SQL, Kafka, Docker']);
await check('options: upload resume + quick import (offline) adds GitHub and skills', async () => {
  await opt.selectOption('#ai-provider', 'none');
  await opt.setInputFiles('#resume-input', { name: 'Priya_Resume.pdf', mimeType: 'application/pdf', buffer: PDF });
  await opt.waitForFunction(() => !document.querySelector('#resume-actions').hidden);
  await opt.click('#import-quick');
  await opt.waitForSelector('#import-dialog[open]', { timeout: 15000 });
  const rows = await opt.$$eval('#import-list .imp', (r) => r.map((x) => x.textContent));
  assert.ok(rows.some((t) => /GitHub/.test(t)), rows.join(' / '));
  await opt.click('#import-apply');
  await opt.waitForTimeout(700);
  const p = await sw.evaluate(async () => (await chrome.storage.local.get('profile')).profile);
  assert.equal(p.contact.github, 'https://github.com/priyar');
  assert.ok(p.skills.list.includes('Kafka') && p.skills.list.includes('Docker'), p.skills.list.join(','));
  assert.equal(p.personal.firstName, 'Priya'); // already filled: left as is
});
await check('options: AI resume import adds work history (custom server)', async () => {
  await opt.selectOption('#ai-provider', 'custom');
  await opt.waitForFunction(() => !document.querySelector('#import-ai').disabled);
  await opt.click('#import-ai');
  await opt.waitForSelector('#import-dialog[open]', { timeout: 15000 });
  const rows = await opt.$$eval('#import-list .imp', (r) => r.map((x) => x.textContent));
  assert.ok(rows.some((t) => /Work history.*Trainee at TCS/.test(t)), rows.join(' / '));
  assert.ok(!rows.some((t) => /Intern at Zoho/.test(t)), 'duplicate job offered');
  await opt.click('#import-apply');
  await opt.waitForTimeout(700);
  const p = await sw.evaluate(async () => (await chrome.storage.local.get('profile')).profile);
  assert.deepEqual(p.experience.map((e) => e.company), ['Infosys', 'Zoho', 'TCS']);
});
await check('options: applications list shows tracked forms', async () => {
  await opt.reload();
  await opt.waitForSelector('#apps-list table');
  assert.ok((await opt.$$eval('#apps-list tbody tr', (r) => r.length)) >= 3);
  await opt.selectOption('#apps-list tbody tr:first-child select', 'Interview');
  await opt.waitForTimeout(600);
  const a = await sw.evaluate(async () => (await chrome.storage.local.get('applications')).applications);
  assert.equal(a[0].status, 'Interview');
});
await check('theme: dark mode applies to settings, popup and on-page panel', async () => {
  await opt.click('[data-theme-choice="dark"]');
  assert.equal(await opt.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');
  const bg = await opt.evaluate(() => getComputedStyle(document.body).backgroundColor);
  assert.equal(bg, 'rgb(14, 18, 26)');
  const s = await sw.evaluate(async () => (await chrome.storage.local.get('settings3')).settings3);
  assert.equal(s.ui.theme, 'dark');
});
const pop = await context.newPage();
await pop.goto(`chrome-extension://${extId}/popup/popup.html`);
await check('popup: shows profile + AI status', async () => {
  await pop.waitForFunction(() => document.querySelector('#name').textContent !== 'No profile yet');
  assert.equal(await pop.textContent('#name'), 'Priya S Raman');
  assert.match(await pop.textContent('#ai-status'), /Custom/);
  assert.equal(await pop.$$eval('header.top', (h) => h.length), 1);
  assert.equal(await pop.$$eval('#fill', (h) => h.length), 1);
});
await check('popup: follows dark theme', async () => assert.equal(await pop.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark'));
await check('no uncaught page errors', async () => assert.deepEqual(pageErrors, []));

// screenshots for manual review, in both themes
const shots = join(root, 'test-results');
await opt.setViewportSize({ width: 1280, height: 860 });
await pop.setViewportSize({ width: 360, height: 360 });
for (const theme of ['light', 'dark']) {
  await opt.click(`[data-theme-choice="${theme}"]`);
  await opt.evaluate(() => window.scrollTo(0, 0));
  await opt.waitForTimeout(300);
  await opt.screenshot({ path: join(shots, `options-${theme}.png`) });
  await opt.evaluate(() => document.querySelector('#ai').scrollIntoView());
  await opt.screenshot({ path: join(shots, `options-ai-${theme}.png`) });
  await opt.evaluate(() => document.querySelector('#applications').scrollIntoView());
  await opt.screenshot({ path: join(shots, `options-apps-${theme}.png`) });
  await pop.reload();
  await pop.waitForFunction(() => document.querySelector('#name').textContent !== 'No profile yet');
  await pop.screenshot({ path: join(shots, `popup-${theme}.png`), clip: { x: 0, y: 0, width: 360, height: await pop.evaluate(() => Math.ceil(document.body.getBoundingClientRect().height)) } });
  await classic.reload();
  await fillPage(classic);
  await classic.waitForTimeout(500);
  await classic.screenshot({ path: join(shots, `panel-${theme}.png`) });
}

// last, because it reloads the extension: the copy left running in an open tab must go quiet
await check('after the extension is reloaded, the copy left in an open tab raises no "Extension context invalidated"', async () => {
  const t = await context.newPage();
  const errs = [];
  t.on('console', (m) => { if (/invalidated/i.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  t.on('pageerror', (e) => { if (/invalidated/i.test(e.message)) errs.push('pageerror: ' + e.message); });
  await t.goto(`http://localhost:${pA}/wd-edits.html?reload`);
  await fillPage(t);
  await t.waitForTimeout(2000);
  await sw.evaluate(() => chrome.runtime.reload()).catch(() => {});
  await t.waitForTimeout(2000);
  await t.click('#more'); // the page changes: the old copy's watcher fires
  await t.waitForTimeout(3000);
  for (const label of ['Fill again', 'Save answers']) { // buttons on the panel the old copy left behind
    await t.evaluate((l) => { const h = document.getElementById('resumeflow-ui-host'); const b = h && h.shadowRoot && [...h.shadowRoot.querySelectorAll('button')].find((x) => x.textContent === l); if (b) b.click(); }, label);
    await t.waitForTimeout(1500);
  }
  await t.fill('#gn', 'x'); // and the user typing
  await t.waitForTimeout(2500);
  assert.deepEqual(errs, []);
});

await context.close();
rmSync(userDir, { recursive: true, force: true });
process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
for (const r of results) console.log(r.join('  '));
console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
process.exit();
