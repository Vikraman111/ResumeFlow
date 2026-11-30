import test from 'node:test';
import assert from 'node:assert/strict';
import { RF } from './load.mjs';

test('saved answers match similar questions only', () => {
  const answers = [{ q: 'Why do you want to join our company?', a: 'Because…' }, { q: 'Are you OK with a 2 year service bond?', a: 'Yes' }];
  assert.equal(RF.matcher.matchAnswer('Why do you want to join this company?', answers).a, 'Because…');
  assert.equal(RF.matcher.matchAnswer('Are you comfortable with a 2-year service bond?', answers).a, 'Yes');
  assert.equal(RF.matcher.matchAnswer('Why do you want to leave your current job?', answers), null);
  assert.equal(RF.matcher.matchAnswer('Company', answers), null);
});

test('parseJSON handles fences, chatter and <think> blocks', () => {
  const P = RF.providers.parseJSON;
  assert.deepEqual(P('```json\n{"answers":{"f1":"Yes"}}\n```'), { answers: { f1: 'Yes' } });
  assert.deepEqual(P('<think>hmm {not json}</think>Sure! {"answers":{"f2":"a } b"}} hope it helps'), { answers: { f2: 'a } b' } });
  assert.equal(P('no json here'), null);
});

test('provider resolve + readiness', () => {
  const ai = { provider: 'groq', keys: {}, models: {}, baseUrls: {} };
  assert.equal(RF.providers.isReady(RF.providers.resolve(ai)), false);
  ai.keys.groq = 'gsk_test';
  const cfg = RF.providers.resolve(ai);
  assert.equal(RF.providers.isReady(cfg), true);
  assert.equal(cfg.baseUrl, 'https://api.groq.com/openai/v1');
  const local = RF.providers.resolve({ provider: 'ollama', keys: {}, models: {}, baseUrls: {} });
  assert.equal(RF.providers.isReady(local), true);
  assert.equal(local.baseUrl, 'http://localhost:11434/v1');
  assert.equal(RF.providers.isReady(RF.providers.resolve({ provider: 'custom', keys: {}, models: {}, baseUrls: {} })), false);
});

test('v2 data migrates to the v3 profile', () => {
  const old = {
    personal: { firstName: 'Ravi', lastName: 'K', email: 'r@x.in', phone: '+91 98765 43210', address: '1 Main Rd', city: 'Pune', state: 'Maharashtra', pinCode: '411001', country: 'India', linkedIn: 'https://linkedin.com/in/r', gender: 'Male', dateOfBirth: '2000-01-02' },
    experience: [{ company: 'TCS', title: 'Engineer', current: true, startDate: '2022-07' }],
    education: [{ school: 'COEP', degree: "Bachelor's (B.Tech/B.E/BCA/B.Sc/BA/B.Com)", field: 'IT', endDate: '2022-05', percentage: '8.1' }],
    skills: ['React'], languages: ['English', 'Marathi'], ctcCurrent: '4.5 LPA', ctcExpected: '700000', noticePeriod: '2 Months',
    totalExperience: '2', fresher: false, sscPercentage: '90', category: 'OBC', differentlyAbled: 'No'
  };
  const { profile: p, settings } = RF.profile.migrateV2(old, { groqApiKey: 'gsk_x' });
  assert.equal(p.contact.phone, '9876543210');
  assert.equal(p.address.current.pin, '411001');
  assert.equal(p.career.currentCtc, '4.5');
  assert.equal(p.career.expectedCtc, '7');
  assert.equal(p.career.noticeDays, '60');
  assert.equal(p.career.currentCompany, 'TCS');
  assert.equal(p.edu.ug.cgpa, '8.1');
  assert.equal(p.edu.ssc.percentage, '90');
  assert.equal(settings.ai.provider, 'groq');
  assert.equal(settings.ai.keys.groq, 'gsk_x');
});

test('completeness counts important fields', () => {
  const p = RF.profile.defaults();
  const c0 = RF.profile.completeness(p);
  assert.ok(c0.percent < 30);
  assert.ok(c0.missing.includes('Email'));
});

test('AI summary never contains sensitive personal data', () => {
  const p = RF.profile.defaults();
  Object.assign(p.personal, { firstName: 'A', category: 'SC', dob: '1999-01-01', fatherName: 'Dad' });
  Object.assign(p.contact, { email: 'a@b.c', phone: '9999999999' });
  p.address.current.line1 = 'Secret street';
  const s = JSON.stringify(RF.profile.aiSummary(p));
  for (const bad of ['SC', '1999-01-01', 'Dad', 'a@b.c', '9999999999', 'Secret street']) assert.ok(!s.includes(bad), bad);
});
