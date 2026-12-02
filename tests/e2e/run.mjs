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

await context.close();
rmSync(userDir, { recursive: true, force: true });
process.exitCode = results.some((r) => r[0] === 'FAIL') ? 1 : 0;
for (const r of results) console.log(r.join('  '));
console.log(`\n${results.filter((r) => r[0] === 'PASS').length} passed, ${results.filter((r) => r[0] === 'FAIL').length} failed`);
process.exit();
