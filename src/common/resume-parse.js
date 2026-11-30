// Offline resume reader: pulls the obvious facts out of resume text without any AI.
// Output has the same shape as the profile (partial). Unit-tested in tests/unit.
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  var HEAD = /^(skills|technical skills|key skills|core skills|technologies|tech stack|tools|education|academic|qualifications|experience|work experience|professional experience|employment|internships?|projects|certifications?|achievements|awards|languages|summary|profile|objective|about me|contact|personal details|hobbies|interests|extra[- ]curricular|positions? of responsibility|declaration)\b[\s:]*$/i;

  function lines(text) {
    return String(text || '').replace(/\r/g, '').split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }

  function section(ls, re) {
    var out = [], on = false;
    for (var i = 0; i < ls.length; i++) {
      var l = ls[i];
      if (HEAD.test(l) && l.length < 40) { if (on) break; if (re.test(l)) { on = true; continue; } }
      else if (on) out.push(l);
    }
    return out;
  }

  var LEVEL = [
    ['pg', /\b(m\.?\s?tech|m\.e\.?|mba|mca|m\.?\s?sc|m\.?\s?com|master|post[\s-]?graduat|pgdm)\b/i],
    ['ug', /\b(b\.?\s?tech|b\.e\.?|bca|b\.?\s?sc|b\.?\s?com|bba|b\.a\.?|bachelor|undergraduate)\b/i],
    ['diploma', /\b(diploma|polytechnic)\b/i],
    ['hsc', /\b(12th|xii|hsc|higher secondary|intermediate|puc|senior secondary|class 12)\b/i],
    ['ssc', /\b(10th|sslc|ssc|matric|secondary school|class 10|class x)\b/i]
  ];
  var DEGREE = /\b(B\.?\s?Tech|B\.E\.?|BCA|B\.?\s?Sc|B\.?\s?Com|BBA|B\.A\.?|M\.?\s?Tech|M\.E\.?|MBA|MCA|M\.?\s?Sc|M\.?\s?Com|PGDM|Diploma)\b/i;

  function levelOf(line) {
    for (var k = 0; k < LEVEL.length; k++) if (LEVEL[k][1].test(line)) return LEVEL[k][0];
    return null;
  }

  function parse(text) {
    var ls = lines(text);
    var all = ls.join('\n');
    var p = { personal: {}, contact: {}, address: { current: {} }, career: {}, edu: { ug: {}, pg: {}, diploma: {}, hsc: {}, ssc: {} }, skills: { list: [], certifications: [] } };
    var m;

    if ((m = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(all))) p.contact.email = m[0];
    if ((m = /(?:\+?91[\s-]?)?(?:\(?0\)?[\s-]?)?([6-9]\d{4})[\s-]?(\d{5})\b/.exec(all))) p.contact.phone = m[1] + m[2];
    if ((m = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+\/?/i.exec(all))) p.contact.linkedin = m[0].replace(/^(?!https?:)/, 'https://');
    if ((m = /(?:https?:\/\/)?github\.com\/[A-Za-z0-9_-]+\/?/i.exec(all))) p.contact.github = m[0].replace(/^(?!https?:)/, 'https://');
    var urls = all.match(/https?:\/\/[^\s|,]+/gi) || [];
    var other = urls.filter(function (u) { return !/linkedin|github|mailto/i.test(u); })[0];
    if (other) p.contact.portfolio = other;
    if ((m = /\b([1-9]\d{2})\s?(\d{3})\b(?=[^\d]|$)/.exec(all.replace(/[6-9]\d{4}[\s-]?\d{5}/g, ''))) && /pin|chennai|mumbai|delhi|bengaluru|bangalore|hyderabad|pune|kolkata|india|nagar|road|street/i.test(all)) p.address.current.pin = m[1] + m[2];

    // Name: first short line with only letters (resumes almost always start with it)
    for (var i = 0; i < Math.min(6, ls.length); i++) {
      var l = ls[i].replace(/^(name\s*[:\-]\s*)/i, '');
      if (/^[A-Za-z][A-Za-z .']{2,40}$/.test(l) && l.split(' ').length <= 4 && !HEAD.test(l) && !/resume|curriculum|vitae/i.test(l)) {
        var parts = l.replace(/\./g, ' ').split(' ').filter(Boolean).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(); });
        p.personal.firstName = parts[0];
        if (parts.length > 2) p.personal.middleName = parts.slice(1, -1).join(' ');
        if (parts.length > 1) p.personal.lastName = parts[parts.length - 1];
        break;
      }
    }

    // Skills
    var sk = section(ls, /skills|technologies|tech stack|tools/i).join(', ');
    if (sk) {
      var seen = {};
      p.skills.list = sk.replace(/^[^:]{1,30}:/gm, ',').split(/[,|•·●▪;\/]|\s{2,}| - /).map(function (s) { return s.replace(/^[\s:•\-*]+|[\s.]+$/g, ''); })
        .filter(function (s) { var k = s.toLowerCase(); if (!s || s.length > 30 || s.split(' ').length > 4 || seen[k]) return false; seen[k] = 1; return true; }).slice(0, 40);
    }
    var certs = section(ls, /certification/i).map(function (s) { return s.replace(/^[•\-*\s]+/, ''); }).filter(function (s) { return s.length > 3 && s.length < 120; }).slice(0, 15);
    if (certs.length) p.skills.certifications = certs;

    // Education: look at each line plus the next two for level, score and year
    var edu = section(ls, /education|academic|qualification/i);
    var src = edu.length ? edu : ls;
    for (var j = 0; j < src.length; j++) {
      var lvl = levelOf(src[j]);
      if (!lvl) continue;
      // this line plus up to two following lines, stopping at the next education entry
      var block = [src[j]];
      for (var q = j + 1; q < Math.min(src.length, j + 3) && !levelOf(src[q]); q++) block.push(src[q]);
      var win = block.join(' ');
      var e = p.edu[lvl];
      if (e._done) continue;
      e._done = true;
      var cg = /(\d{1,2}\.\d{1,2})\s*(?:\/\s*10|cgpa|gpa|cpi)|(?:cgpa|gpa|cpi)\s*[:\-]?\s*(\d{1,2}(?:\.\d{1,2})?)/i.exec(win);
      if (cg) e.cgpa = cg[1] || cg[2];
      var pc = /(\d{2}(?:\.\d{1,2})?)\s*%|percentage\s*[:\-]?\s*(\d{2}(?:\.\d{1,2})?)/i.exec(win);
      if (pc) e.percentage = pc[1] || pc[2];
      var years = win.match(/\b(19[89]\d|20[0-4]\d)\b/g);
      if (years) { e.year = years[years.length - 1]; if (years.length > 1 && (lvl === 'ug' || lvl === 'pg' || lvl === 'diploma')) e.startYear = years[0]; }
      var dg = DEGREE.exec(src[j]);
      if (dg && (lvl === 'ug' || lvl === 'pg' || lvl === 'diploma')) {
        e.degree = dg[0].trim();
        var br = /\b(?:in|-|–)\s+([A-Z][A-Za-z &]+?)(?:\s*[,(|]|\s+\d|$)/.exec(src[j].slice(dg.index + dg[0].length));
        if (br) e.branch = br[1].trim();
      }
      var inst = block.filter(function (x) { return /college|university|institute|school|vidyalaya|iit|nit|bits/i.test(x); })[0];
      if (inst) e.school = inst.replace(/\s*[,|]?\s*(19|20)\d{2}.*$/, '').replace(/^.*?\b(?=[A-Z][a-z]+\s.*(college|university|institute|school))/i, '').slice(0, 120);
    }
    Object.keys(p.edu).forEach(function (k) { delete p.edu[k]._done; });

    // Summary
    var sum = section(ls, /summary|profile|objective|about me/i).join(' ');
    if (sum.length > 40) p.career.summary = sum.slice(0, 1200);
    var exp = section(ls, /experience|employment/i);
    p.career.status = exp.length ? 'Experienced' : 'Fresher';
    return p;
  }

  RF.resumeParse = { parse: parse };
})(globalThis);
