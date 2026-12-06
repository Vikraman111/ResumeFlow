import test from 'node:test';
import assert from 'node:assert/strict';
import { RF, d, opts } from './load.mjs';

const key = (desc) => (RF.matcher.classify(desc) || {}).key || null;

const CASES = [
  [d('First Name'), 'personal.firstName'],
  [d('', { name: 'first_name' }), 'personal.firstName'],
  [d('Last Name / Surname'), 'personal.lastName'],
  [d('Full Name'), 'fullName'],
  [d('Name'), 'fullName'],
  [d('Candidate Name'), 'fullName'],
  [d("Father's Name"), 'personal.fatherName'],
  [d('Email Address', { inputType: 'email' }), 'contact.email'],
  [d('Email', { name: 'father_email' }), null],
  [d('Mobile Number', { inputType: 'tel' }), 'contact.phone'],
  [d('Phone (with country code)'), 'contact.phone'],
  [d('Country Code', { kind: 'select', options: opts('+91', '+1') }), 'countryCode'],
  [d('Alternate Mobile Number'), 'contact.altPhone'],
  [d('PIN Code', { inputType: 'tel' }), 'address.current.pin'],
  [d('Pincode'), 'address.current.pin'],
  [d('Address Line 1'), 'address.current.line1'],
  [d('Address Line 2'), 'address.current.line2'],
  [d('Permanent Address'), 'address.permanent.line1'],
  [d('City', { section: 'Permanent Address' }), 'address.permanent.city'],
  [d('City'), 'address.current.city'],
  [d('State', { kind: 'select' }), 'address.current.state'],
  [d('Statement of purpose', { kind: 'textarea' }), null],
  [d('Current Location'), 'career.currentCity'],
  [d('Date of Birth', { inputType: 'date', kind: 'date' }), 'personal.dob'],
  [d('Gender', { kind: 'radio', options: opts('Male', 'Female') }), 'personal.gender'],
  [d('LinkedIn Profile URL'), 'contact.linkedin'],
  [d('GitHub'), 'contact.github'],
  [d('Portfolio / Website'), 'contact.portfolio'],
  [d('Percentage', { section: 'Class X Details' }), 'edu.ssc.score'],
  [d('12th Percentage'), 'edu.hsc.score'],
  [d('CGPA', { section: 'Graduation Details' }), 'edu.ug.score'],
  [d('Year of Passing', { section: 'Post Graduation' }), 'edu.pg.year'],
  [d('Board', { section: 'Class XII' }), 'edu.hsc.board'],
  [d('College Name', { section: 'Graduation Details' }), 'edu.ug.school'],
  [d('College Name'), 'edu.auto.school'],
  [d('Branch / Specialization'), 'edu.auto.branch'],
  [d('City', { section: 'Class 10 details' }), 'edu.ssc.city'],
  [d('Highest Qualification', { kind: 'select' }), 'edu.highest'],
  [d('Do you have any active backlogs?', { kind: 'radio', options: opts('Yes', 'No') }), 'edu.backlogs'],
  [d('Current CTC (in LPA)'), 'career.currentCtc'],
  [d('Expected CTC'), 'career.expectedCtc'],
  [d('Notice Period', { kind: 'select' }), 'career.noticeDays'],
  [d('Total Experience (Years)'), 'career.exp'],
  [d('Current Company Name'), 'career.currentCompany'],
  [d('Current Designation'), 'career.currentTitle'],
  [d('Are you willing to relocate?', { kind: 'radio', options: opts('Yes', 'No') }), 'career.relocate'],
  [d('Earliest start date', { inputType: 'date', kind: 'date' }), 'career.earliestJoin'],
  [d('Start Date', { section: 'Graduation', kind: 'date', inputType: 'date' }), null],
  [d('How did you hear about us?', { kind: 'select' }), 'other.howHeard'],
  [d('Key Skills'), 'skills.list'],
  [d('Why do you want to join us?', { kind: 'textarea' }), null],
  [d('Tell us about yourself', { kind: 'textarea' }), 'career.summary'],
  [d('Are you okay with rotational shifts?', { kind: 'radio', options: opts('Yes', 'No') }), 'other.shiftsOk'],
  [d('', { autocomplete: 'postal-code' }), 'address.current.pin'],
  [d('Preferred Location', { kind: 'select' }), 'career.preferredLocations'],
  // Oracle Recruiting Cloud
  [d('Title', { kind: 'combobox', section: 'Contact Information' }), 'personal.prefix'],
  [d('Title', { kind: 'combobox', section: 'Work Experience' }), 'exp.title'],
  [d('Country code Phone Number', { kind: 'combobox', id: 'country-codes-dropdownphoneNumber', name: 'phoneNumber' }), 'countryCode'],
  [d('Phone Number', { inputType: 'tel', id: 'phone', name: 'phoneNumber' }), 'contact.phone'],
  [d('City or Town', { kind: 'combobox', name: 'city' }), 'address.current.city'],
  [d('Pin Code', { kind: 'combobox', name: 'postalCode' }), 'address.current.pin'],
  [d('State', { kind: 'combobox', name: 'region2' }), 'address.current.state']
];

for (const [desc, want] of CASES) {
  test(`classify "${desc.label || desc.name || desc.autocomplete}"${desc.section ? ' [' + desc.section + ']' : ''} -> ${want}`, () => {
    assert.equal(key(desc), want);
  });
}

test('sensitive fields are detected', () => {
  for (const l of ['Aadhaar Number', 'PAN Card Number', 'Bank Account Number', 'Enter OTP', 'Password', 'IFSC Code']) {
    assert.equal(RF.matcher.isSensitive(d(l)), true, l);
  }
  assert.equal(RF.matcher.isSensitive(d('Company Name')), false);
});

// ---- context-dependent fields (work history / education blocks) ----
const CTX_CASES = [
  [d('Job Title', { section: 'Work Experience' }), 'exp.title'],
  [d('Company', { section: 'Work Experience' }), 'exp.company'],
  [d('From', { section: 'Work Experience', inputType: 'month', kind: 'date' }), 'exp.start'],
  [d('To', { section: 'Employment History' }), 'exp.end'],
  [d('I currently work here', { section: 'Work Experience', kind: 'checkbox' }), 'exp.current'],
  [d('Role Description', { section: 'Work Experience', kind: 'textarea' }), 'exp.description'],
  [d('School or University', { section: 'Education' }), 'edu.auto.school'],
  [d('Field of Study', { section: 'Education' }), 'edu.auto.branch'],
  [d('To', { section: 'Education' }), 'edu.auto.year'],
  [d('Overall Result (GPA/CGPA)', { section: 'Education' }), 'edu.auto.score'],
  [d('Phone Device Type', { kind: 'select', attrs: 'phone-device-type' }), 'phoneType'],
  [d('Given Name', { attrs: 'legalNameSection_firstName' }), 'personal.firstName'],
  [d('', { attrs: 'addressSection_city' }), 'address.current.city'],
  [d('', { name: 'org' }), 'career.currentCompany'],
  [d('Available from', { placeholder: 'DD/MM/YYYY' }), 'career.earliestJoin']
];
for (const [desc, want] of CTX_CASES) {
  test(`context classify "${desc.label || desc.attrs || desc.name}" [${desc.section}] -> ${want}`, () => {
    assert.equal(key(desc), want);
  });
}
