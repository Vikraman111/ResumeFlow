import test from 'node:test';
import assert from 'node:assert/strict';
import { RF, d, opts, profile } from './load.mjs';

const M = RF.matcher;
const P = profile();
function val(key, desc, ctx, p = P) {
  const r = M.resolve(key, desc, p, ctx || {});
  if (!r) return null;
  if (desc.options) {
    const i = M.matchOption(desc.options, r.values, r.numeric);
    return i === -1 ? null : desc.options[i].text;
  }
  return r.values[0];
}

test('CTC formats by label unit', () => {
  assert.equal(val('career.currentCtc', d('Current CTC (in LPA)')), '6.5');
  assert.equal(val('career.currentCtc', d('Current CTC (INR per annum)')), '650000');
  assert.equal(val('career.expectedCtc', d('Expected CTC', { inputType: 'number' })), '9');
  assert.equal(val('career.expectedCtc', d('Expected CTC')), '9 LPA');
  assert.equal(val('career.expectedCtc', d('Expected salary per month')), '75000');
});

test('CTC range dropdowns', () => {
  const o = opts('Select', '0-3 Lakhs', '3-6 Lakhs', '6-10 Lakhs', '10+ Lakhs');
  assert.equal(val('career.currentCtc', d('Current CTC', { kind: 'select', options: o })), '6-10 Lakhs');
  const rupees = opts('Below ₹3,00,000', '₹3,00,000 - ₹6,00,000', '₹6,00,000 - ₹12,00,000');
  assert.equal(val('career.expectedCtc', d('Expected CTC', { kind: 'select', options: rupees })), '₹6,00,000 - ₹12,00,000');
});

test('fresher with empty current CTC gets 0', () => {
  const p = profile(); p.career.status = 'Fresher'; p.career.currentCtc = '';
  assert.equal(val('career.currentCtc', d('Current CTC', { inputType: 'number' }), {}, p), '0');
});

test('notice period dropdowns', () => {
  const o = opts('Immediate', '15 Days or less', '1 Month', '2 Months', '3 Months', 'More than 3 Months');
  assert.equal(val('career.noticeDays', d('Notice Period', { kind: 'select', options: o })), '1 Month');
  const p0 = profile(); p0.career.noticeDays = '0';
  assert.equal(val('career.noticeDays', d('Notice Period', { kind: 'select', options: o }), {}, p0), 'Immediate');
  const p60 = profile(); p60.career.noticeDays = '60';
  assert.equal(val('career.noticeDays', d('Notice Period', { kind: 'select', options: o }), {}, p60), '2 Months');
  assert.equal(val('career.noticeDays', d('Notice period (in days)')), '30');
  assert.equal(val('career.noticeDays', d('Notice period')), '30 days');
});

test('experience', () => {
  const o = opts('Fresher', '0-1 years', '1-3 years', '3-5 years', '5+ years');
  assert.equal(val('career.exp', d('Total Experience', { kind: 'select', options: o })), '1-3 years');
  const f = profile(); f.career.status = 'Fresher'; f.career.expYears = '0'; f.career.expMonths = '0';
  assert.equal(val('career.exp', d('Total Experience', { kind: 'select', options: o }), {}, f), 'Fresher');
  assert.equal(val('career.exp', d('Total Experience (Years)')), '2.5');
  assert.equal(val('career.exp', d('Experience (Years)'), { expHasMonthsField: true }), '2');
  assert.equal(val('career.exp', d('Experience (Months)'), { expHasYearsField: true }), '6');
  assert.equal(val('career.exp', d('Total experience in months')), '30');
});

test('phone formats', () => {
  assert.equal(val('contact.phone', d('Mobile Number')), '9876543210');
  assert.equal(val('contact.phone', d('Phone (with country code)')), '+919876543210');
  assert.equal(val('contact.phone', d('Phone (with country code)'), { hasCountryCode: true }), '9876543210');
  assert.equal(val('countryCode', d('Code', { kind: 'select', options: [{ value: '1', text: 'USA (+1)' }, { value: '91', text: 'India (+91)' }] })), 'India (+91)');
});

test('dates', () => {
  assert.equal(val('personal.dob', d('Date of Birth', { inputType: 'date', kind: 'date' })), '1999-04-07');
  assert.equal(val('personal.dob', d('Date of Birth', { placeholder: 'DD/MM/YYYY' })), '07/04/1999');
  assert.equal(val('personal.dob', d('Date of Birth', { placeholder: 'MM-DD-YYYY' })), '04-07-1999');
  assert.equal(val('personal.dob', d('DOB')), '07/04/1999');
  const ej = val('career.earliestJoin', d('Earliest start date', { inputType: 'date', kind: 'date' }));
  assert.match(ej, /^\d{4}-\d{2}-\d{2}$/);
});

test('choice fields', () => {
  assert.equal(val('personal.gender', d('Gender', { kind: 'radio', options: opts('Male', 'Female', 'Others') })), 'Female');
  assert.equal(val('personal.category', d('Category', { kind: 'select', options: opts('GEN', 'OBC-NCL', 'SC', 'ST', 'EWS') })), 'GEN');
  assert.equal(val('address.current.state', d('State', { kind: 'select', options: opts('KA', 'TN', 'KL') })), 'TN');
  assert.equal(val('address.current.state', d('State', { kind: 'select', options: opts('Karnataka', 'Tamil Nadu') })), 'Tamil Nadu');
  assert.equal(val('career.relocate', d('Willing to relocate?', { kind: 'radio', options: opts('Yes', 'No') })), 'Yes');
  assert.equal(val('edu.backlogs', d('Any active backlogs?', { kind: 'radio', options: opts('Yes', 'No') })), 'No');
  assert.equal(val('edu.highest', d('Highest Qualification', { kind: 'select', options: opts('10th', '12th', 'Diploma', 'Graduation', 'Post Graduation') })), 'Graduation');
  assert.equal(val('personal.maritalStatus', d('Marital Status', { kind: 'select', options: opts('Unmarried', 'Married') })), 'Unmarried');
  const f = profile(); f.career.status = 'Fresher';
  assert.equal(val('career.status', d('Are you a fresher?', { kind: 'radio', options: opts('Yes', 'No') }), {}, f), 'Yes');
  assert.equal(val('career.status', d('Experience level', { kind: 'select', options: opts('Fresher', 'Experienced') })), 'Experienced');
});

test('address composition', () => {
  assert.equal(val('address.current.line1', d('Address Line 1'), { hasLine2: true, hasCity: true }), 'Flat 4, 12 MG Road');
  assert.equal(val('address.current.line1', d('Address'), { hasCity: true }), 'Flat 4, 12 MG Road, Adyar');
  assert.equal(val('address.current.line1', d('Address', { kind: 'textarea' })), 'Flat 4, 12 MG Road, Adyar, Chennai, Tamil Nadu - 600020');
  assert.equal(val('address.permanent.city', d('City')), 'Chennai'); // permanentSame defaults to Yes
});

test('education values', () => {
  assert.equal(val('edu.ug.score', d('CGPA')), '8.4');
  assert.equal(val('edu.ug.score', d('Percentage')), null); // no percentage stored, don't guess
  assert.equal(val('edu.hsc.score', d('Marks')), '91.2');
  assert.equal(val('edu.auto.school', d('College Name')), 'PSG College of Technology');
  assert.equal(val('edu.ug.year', d('Year of Passing', { kind: 'select', options: opts('2020', '2021', '2022', '2023') })), '2022');
  assert.equal(val('skills.list', d('Key Skills')), 'Java, Spring Boot, SQL');
});

test('maxLength truncation', () => {
  assert.equal(val('career.summary', d('Summary', { kind: 'textarea', maxLength: 20 })).length <= 20, true);
});

test('parseRange', () => {
  assert.deepEqual(M.parseRange('15 Days or less', 'days'), [0, 15]);
  assert.deepEqual(M.parseRange('More than 3 Months', 'days'), [90, Infinity]);
  assert.deepEqual(M.parseRange('3-6 Lakhs', 'lakhs'), [3, 6]);
  assert.deepEqual(M.parseRange('1-3 years', 'years'), [1, 3]);
});

test('work history entries map to repeated blocks', () => {
  const p = profile();
  p.experience = [
    { company: 'Zoho', title: 'Intern', start: '2021-12', end: '2022-05', current: false, description: 'Internship' },
    { company: 'Infosys', title: 'Systems Engineer', start: '2022-07', current: true, description: 'Built APIs' }
  ];
  assert.equal(val('exp.company', d('Company', { groupIndex: 0 }), {}, p), 'Infosys'); // current job first
  assert.equal(val('exp.company', d('Company', { groupIndex: 1 }), {}, p), 'Zoho');
  assert.equal(val('exp.start', d('From', { groupIndex: 1, inputType: 'month' }), {}, p), '2021-12');
  assert.equal(val('exp.start', d('From', { groupIndex: 1 }), {}, p), '12/2021');
  assert.equal(val('exp.end', d('To', { groupIndex: 0 }), {}, p), null); // current job has no end date
  assert.equal(val('exp.current', d('I currently work here', { groupIndex: 0, kind: 'checkbox' }), {}, p), 'true');
  assert.equal(val('exp.company', d('Company', { groupIndex: 2 }), {}, p), null);
  const onlyCareer = profile(); // no experience list -> falls back to current company
  assert.equal(val('exp.company', d('Company', { groupIndex: 0 }), {}, onlyCareer), 'Infosys');
});

test('education blocks follow highest-first order', () => {
  assert.deepEqual(M.filledLevels(P), ['ug', 'hsc', 'ssc']);
  assert.equal(val('edu.auto.school', d('School', { groupIndex: 0 })), 'PSG College of Technology');
  assert.equal(val('edu.auto.year', d('To', { groupIndex: 1 })), '2018');
  assert.equal(val('edu.ug.degree', d('Degree', { kind: 'select', options: opts('High School / Secondary', "Bachelor's Degree", "Master's Degree") })), "Bachelor's Degree");
});

test('split date parts', () => {
  assert.deepEqual(M.datePartValues('07/04/1999', 'day'), ['07', '7']);
  assert.deepEqual(M.datePartValues('1999-04-07', 'month'), ['04', '4', 'April', 'Apr']);
  assert.deepEqual(M.datePartValues('2022-07', 'year'), ['2022', '22']);
  assert.deepEqual(M.datePartValues('2022', 'month'), []);
});

test('phone device type', () => {
  assert.equal(val('phoneType', d('Phone Device Type', { kind: 'select', options: opts('Landline', 'Mobile') })), 'Mobile');
});
