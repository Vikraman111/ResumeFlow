import test from 'node:test';
import assert from 'node:assert/strict';
import { RF, d, opts, profile } from './load.mjs';

const key = (desc) => (RF.matcher.classify(desc) || {}).key || null;
const job = (label, extra = {}) => d(label, { section: 'Professional Experience (2)', ...extra });

test('job blocks: country, state and city belong to the job, not the home address', () => {
  assert.equal(key(job('Country', { kind: 'select', options: opts('India', 'USA') })), 'exp.country');
  assert.equal(key(job('State', { kind: 'select' })), 'exp.state');
  assert.equal(key(job('State/Province', { kind: 'select' })), 'exp.state');
  assert.equal(key(job('City')), 'exp.city');
  assert.equal(key(job('Employer')), 'exp.company');
  // outside a job block they are still the address
  assert.equal(key(d('Country', { kind: 'select', section: 'Contact Information' })), 'address.current.country');
  assert.equal(key(d('City', { section: 'Address' })), 'address.current.city');
});

test('dates with a format hint in the label are the job dates', () => {
  assert.equal(key(job('Start Date (Month / Day / Year)', { kind: 'select', datePart: 'month' })), 'exp.start');
  assert.equal(key(job('End Date (Month / Day / Year)', { kind: 'select', datePart: 'day' })), 'exp.end');
  assert.equal(key(job('From (MM/YYYY)')), 'exp.start');
});

test('job location resolves to country, state and city', () => {
  const p = profile();
  p.career.currentCompany = '';
  p.experience = [
    { company: 'Voxit Media Tech', title: 'AI Engineer', location: 'Bengaluru', start: '2025-06', end: '2026-05' },
    { company: 'Acme', title: 'Intern', location: 'Pune, Maharashtra', start: '2024-01', end: '2024-06' },
    { company: 'Globex', title: 'Engineer', location: 'Singapore', start: '2023-01', end: '2023-12' }
  ];
  const r = (label, gi, extra) => RF.matcher.resolve(RF.matcher.classify(job(label, extra)).key, { ...job(label, extra), groupIndex: gi }, p, {});
  assert.deepEqual(r('Country', 0, { kind: 'select' }).values.slice(0, 1), ['India']);
  assert.ok(r('State', 0, { kind: 'select' }).values.includes('Karnataka'));
  assert.deepEqual(r('City', 0).values, ['Bengaluru']);
  assert.ok(r('State', 1, { kind: 'select' }).values.includes('Maharashtra'));
  assert.deepEqual(r('City', 1).values, ['Pune']);
  assert.deepEqual(r('Country', 2, { kind: 'select' }).values, ['Singapore']);
});

test('split job date boxes get month, day 1 and year', () => {
  const p = profile();
  p.career.currentCompany = '';
  p.experience = [{ company: 'Voxit', title: 'AI Engineer', start: '2025-06', end: '2026-05' }];
  const desc = (part) => ({ ...job('Start Date (Month / Day / Year)', { kind: 'select', datePart: part }), groupIndex: 0 });
  const res = RF.matcher.resolve('exp.start', desc('month'), p, {});
  assert.equal(res.values[0], '2025-06-01');
  assert.ok(RF.matcher.datePartValues(res.values[0], 'month').includes('June'));
  assert.ok(RF.matcher.datePartValues(res.values[0], 'day').includes('1'));
});

test('name prefix', () => {
  assert.equal(key(d('Prefix', { kind: 'combobox' })), 'personal.prefix');
  assert.equal(key(d('Salutation', { kind: 'select', options: opts('Mr.', 'Ms.', 'Dr.') })), 'personal.prefix');
  assert.equal(key(d('Title', { kind: 'select', options: opts('Mr', 'Mrs', 'Ms') })), 'personal.prefix');
  assert.notEqual(key(d('Title', { kind: 'text' })), 'personal.prefix');
  const p = profile(); // Female
  const res = RF.matcher.resolve('personal.prefix', d('Prefix', { kind: 'select' }), p, {});
  const o = opts('Select One', 'Dr.', 'Mr.', 'Mrs.', 'Ms.');
  assert.equal(o[RF.matcher.matchOption(o, res.values)].text, 'Ms.');
  p.personal.prefix = 'Dr';
  assert.equal(o[RF.matcher.matchOption(o, RF.matcher.resolve('personal.prefix', d('Prefix'), p, {}).values)].text, 'Dr.');
});

test('reasoning models are recognised', () => {
  for (const m of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'gpt-5-mini', 'o4-mini', 'deepseek-r1-distill-llama-70b', 'qwen/qwen3-32b']) assert.ok(RF.providers.isReasoningModel(m), m);
  for (const m of ['llama-3.3-70b-versatile', 'gpt-4o-mini', 'gpt-4.1-mini', 'claude-opus-5-5', 'gemini-2.5-flash']) assert.ok(!RF.providers.isReasoningModel(m), m);
});
