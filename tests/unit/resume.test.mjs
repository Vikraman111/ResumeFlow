import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import './load.mjs';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src');
vm.runInThisContext(readFileSync(join(src, 'common/resume-parse.js'), 'utf8'));
const { parse } = globalThis.RF.resumeParse;

const RESUME = `PRIYA RAMAN
Backend Developer | Chennai, Tamil Nadu 600020
priya.raman@example.com | +91 98765 43210 | linkedin.com/in/priya-raman | github.com/priyar
SUMMARY
Backend engineer with 2.5 years building payment APIs in Java and Spring Boot at scale.
EXPERIENCE
Infosys, Systems Engineer Jul 2022 - Present
EDUCATION
B.E in Computer Science, PSG College of Technology 2018 - 2022
CGPA: 8.4
Class XII, DAV Higher Secondary School, 2018 - 91.2%
Class X (CBSE), DAV School, 2016 - 94%
SKILLS
Java, Spring Boot, SQL | Kafka • Docker
CERTIFICATIONS
AWS Certified Cloud Practitioner`;

test('offline resume parser extracts the basics', () => {
  const p = parse(RESUME);
  assert.equal(p.personal.firstName, 'Priya');
  assert.equal(p.personal.lastName, 'Raman');
  assert.equal(p.contact.email, 'priya.raman@example.com');
  assert.equal(p.contact.phone, '9876543210');
  assert.equal(p.contact.linkedin, 'https://linkedin.com/in/priya-raman');
  assert.equal(p.contact.github, 'https://github.com/priyar');
  assert.equal(p.address.current.pin, '600020');
  assert.deepEqual(p.skills.list, ['Java', 'Spring Boot', 'SQL', 'Kafka', 'Docker']);
  assert.deepEqual(p.skills.certifications, ['AWS Certified Cloud Practitioner']);
  assert.equal(p.edu.ug.degree, 'B.E');
  assert.equal(p.edu.ug.branch, 'Computer Science');
  assert.equal(p.edu.ug.cgpa, '8.4');
  assert.equal(p.edu.ug.year, '2022');
  assert.equal(p.edu.ug.startYear, '2018');
  assert.equal(p.edu.hsc.percentage, '91.2');
  assert.equal(p.edu.ssc.percentage, '94');
  assert.equal(p.edu.ssc.year, '2016');
  assert.equal(p.career.status, 'Experienced');
  assert.match(p.career.summary, /payment APIs/);
});
