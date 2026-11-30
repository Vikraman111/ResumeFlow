// Loads the extension's plain scripts into this Node process (they attach to globalThis.RF).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
for (const f of ['common/profile.js', 'common/providers.js', 'content/matcher.js']) {
  vm.runInThisContext(readFileSync(join(src, f), 'utf8'), { filename: f });
}
export const RF = globalThis.RF;

export function profile() {
  const p = RF.profile.defaults();
  Object.assign(p.personal, { firstName: 'Priya', middleName: '', lastName: 'Raman', gender: 'Female', dob: '1999-04-07', category: 'General', maritalStatus: 'Single' });
  Object.assign(p.contact, { email: 'priya@example.com', phone: '9876543210', linkedin: 'https://www.linkedin.com/in/priya', github: 'https://github.com/priya' });
  Object.assign(p.address.current, { line1: 'Flat 4, 12 MG Road', line2: 'Adyar', city: 'Chennai', state: 'Tamil Nadu', pin: '600020', country: 'India' });
  Object.assign(p.career, { status: 'Experienced', expYears: '2', expMonths: '6', currentCompany: 'Infosys', currentTitle: 'Systems Engineer', currentCtc: '6.5', expectedCtc: '9', noticeDays: '30', relocate: 'Yes', summary: 'Backend engineer with 2.5 years in Java and Spring.' });
  p.edu.highest = 'Graduation';
  p.edu.ug = { degree: 'B.E', branch: 'Computer Science', school: 'PSG College of Technology', university: 'Anna University', year: '2022', startYear: '2018', cgpa: '8.4', percentage: '' };
  p.edu.hsc = { board: 'State Board', school: 'DAV School', stream: '', year: '2018', percentage: '91.2' };
  p.edu.ssc = { board: 'CBSE', school: 'DAV School', year: '2016', percentage: '94' };
  p.skills.list = ['Java', 'Spring Boot', 'SQL'];
  return p;
}

export function d(label, extra = {}) {
  return { kind: 'text', inputType: 'text', label, name: '', id: '', placeholder: '', autocomplete: '', section: '', legend: '', context: '', options: null, maxLength: 0, ...extra };
}
export const opts = (...texts) => texts.map((t) => ({ value: t, text: t }));
