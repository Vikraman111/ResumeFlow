// ResumeFlow matcher — pure logic (no DOM). Decides which profile value belongs in a
// form field and how to format it. Unit-tested in Node (tests/unit).
(function (g) {
  'use strict';
  var RF = g.RF = g.RF || {};

  // ---------- text helpers ----------
  function splitCamel(s) { return String(s || '').replace(/([a-z0-9])([A-Z])/g, '$1 $2'); }
  function norm(s) {
    return splitCamel(s).toLowerCase()
      .replace(/[’']/g, '')
      .replace(/[_\-.\[\]\/\\:|()]+/g, ' ')
      .replace(/[^a-z0-9%+₹?\s]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function lower(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
  function filled(v) { return v !== undefined && v !== null && String(v).trim() !== ''; }
  function any(res, text) {
    if (!text) return false;
    for (var i = 0; i < res.length; i++) if (res[i].test(text)) return true;
    return false;
  }

  // ---------- education level / address kind context ----------
  var LEVELS = [
    ['pg', /post[\s-]?grad|\bpg\b|\bmasters?\b|\bm\.?\s?tech\b|\bm\.e\.?(\s|$)|\bmba\b|\bmca\b|\bm\.?\s?sc\b|\bm\.?\s?com\b|\bpgdm\b/],
    ['hsc', /\b12\s?(th)?\b|\bxii\s?(th)?\b|twelfth|\bhsc\b|higher secondary|\bintermediate\b|\bpuc\b|pre[\s-]?university|senior secondary|\bplus two\b|\+2\b/],
    ['diploma', /\bdiploma\b|polytechnic/],
    ['ssc', /\b10\s?th\b|\bclass\s*(10|x)\b|\bx\s?(th|std)\b|tenth|\bssc\b|\bsslc\b|matric|\bhigh school\b|\bsecondary school\b/],
    ['ug', /\bgraduat|under[\s-]?grad|\bug\b|bachelor|\bb\.?\s?tech\b|\bb\.e\.?(\s|$)|\bb\.?\s?sc\b|\bbca\b|\bb\.?\s?com\b|\bbba\b|\bdegree\b|\bengineering\b/]
  ];
  function levelIn(text) {
    var t = lower(text);
    if (!t) return null;
    for (var i = 0; i < LEVELS.length; i++) if (LEVELS[i][1].test(t)) return LEVELS[i][0];
    return null;
  }
  function levelsIn(text) {
    var t = lower(text), out = [];
    LEVELS.forEach(function (l) { if (l[1].test(t)) out.push(l[0]); });
    return out;
  }
  // Level from label first, then section heading / group legend; nearby text only if unambiguous.
  function detectLevel(d) {
    var l = levelIn(d.label) || levelIn(d.name + ' ' + d.id) || levelIn(d.section) || levelIn(d.legend);
    if (l) return { level: l, strong: true };
    var near = levelsIn(d.context);
    if (near.length === 1) return { level: near[0], strong: false };
    return null;
  }
  function addressKind(d) {
    var t = lower([d.label, d.name, d.id, d.section, d.legend].join(' '));
    return /permanent|native|home ?town/.test(t) ? 'permanent' : 'current';
  }

  // ---------- rules ----------
  // key: profile path or a special key. Templates: {lvl} education level, {addr} address kind.
  // ac: autocomplete tokens; label/attr/ph: regexes on normalised label / name+id / placeholder;
  // not: disqualifiers checked against label + name/id + placeholder; kinds: allowed field kinds.
  var R = function (key, o) { o.key = key; return o; };
  var ADDR_NOT = /e ?mail|ip address|web ?site|url\b|office|company|college|school|employer/;
  var RULES = [
    // --- sensitive identifiers are filtered before rules run (see isSensitive) ---
    // Education (needs level context) — placed before address so "City" under "Class 10" wins.
    R('edu.{lvl}.board', { label: [/\bboard\b/], attr: [/\bboard\b/], eduNeedsLevel: true, not: [/board ?room|onboard/] }),
    R('edu.{lvl}.university', { label: [/universit/], attr: [/universit/], not: [/college|school|institut/], eduLevels: ['ug', 'pg', 'diploma'] }),
    R('edu.{lvl}.school', { label: [/\bschool\b|\bcollege\b|institut|alma mater|name of (the )?(school|college)/], attr: [/\bschool\b|\bcollege\b|institut/], not: [/year|percent|cgpa|marks|board|city|location|state|address|branch|stream|degree/] }),
    R('edu.{lvl}.degree', { label: [/\bdegree\b|\bqualification\b|\bcourse\b|\bprogram(me)?\b/], attr: [/\bdegree\b|\bcourse\b/], not: [/highest|year|percent|cgpa|marks|college|universit|branch|speciali|stream|school|level/], eduLevels: ['ug', 'pg', 'diploma'] }),
    R('edu.{lvl}.branch', { label: [/\bbranch\b|speciali[sz]ation|\bstream\b|\bmajor\b|discipline|field of study|\bdepartment\b/], attr: [/\bbranch\b|speciali[sz]ation|\bstream\b|\bmajor\b|discipline/], not: [/year|percent|cgpa|apply|applying|interested|prefer/] }),
    R('edu.{lvl}.startYear', { label: [/start(ing)? year|year of (joining|admission|start)|from year|joining year|admission year|\bfrom\b/], attr: [/start ?year|from ?year|join(ing)? year/], eduNeedsLevel: true }),
    R('edu.{lvl}.year', { label: [/year of (passing|completion|graduation)|passing year|pass(ed)? ?out|completion year|graduation year|\bbatch\b|end year|\byear\b/], attr: [/pass(ing)? ?year|year ?of ?pass|grad(uation)? ?year|end ?year|\byear\b/], not: [/start|from|join|admission|gap|experience|birth|backlog|current year/], eduNeedsLevel: true }),
    R('edu.{lvl}.score', { label: [/percent|%|\bmarks\b|aggregate|\bscore\b|\bgrade\b|cgpa|\bgpa\b|\bcpi\b|sgpa/], attr: [/percent|marks|aggregate|cgpa|\bgpa\b|\bscore\b/], not: [/backlog|gap|test score|aptitude|ielts|toefl|gre|gmat|cat score/] }),
    R('edu.{lvl}.city', { label: [/\bcity\b|\blocation\b/], attr: [/\bcity\b/], eduNeedsLevel: true, strongLevel: true }),

    R('edu.highest', { label: [/highest (qualification|education|degree|level)|education(al)? (level|qualification)|^qualification$/], attr: [/highest ?(qualification|education|degree)/] }),
    R('edu.backlogs', { label: [/backlog|arrear|\bkt\b|\batkt\b/], attr: [/backlog|arrear/], not: [/history|total|ever|cleared/] }),
    R('edu.backlogHistory', { label: [/(total|history|ever|cleared).*(backlog|arrear)|(backlog|arrear).*(history|ever)/] }),
    R('edu.gapYears', { label: [/gap (year|in (education|studies|career))|education(al)? gap|year gap|years of gap|\bgap\b/], attr: [/gap/], not: [/reason|explain|why/] }),
    R('edu.gapReason', { label: [/(reason|explain|why).*\bgap\b|\bgap\b.*(reason|explain)/] }),

    // Names
    R('personal.firstName', { ac: ['given-name'], label: [/\bfirst ?name\b|\bgiven ?name\b|\bfname\b|\bforename\b/], attr: [/\bfirst ?name\b|\bgiven ?name\b|\bfname\b|\bf name\b/], not: [/father|mother|guardian|spouse|nominee|referr|manager|emergency/] }),
    R('personal.middleName', { ac: ['additional-name'], label: [/middle ?name/], attr: [/middle ?name|\bmname\b/], not: [/father|mother/] }),
    R('personal.lastName', { ac: ['family-name'], label: [/\blast ?name\b|\bsur ?name\b|\bfamily ?name\b|\blname\b/], attr: [/\blast ?name\b|\bsur ?name\b|\bfamily ?name\b|\blname\b|\bl name\b/], not: [/father|mother|guardian|spouse|nominee|referr|manager|emergency/] }),
    R('personal.preferredName', { label: [/preferred (first )?name|nick ?name|known as|what should we call you/], attr: [/preferred ?name|nick ?name/] }),
    R('personal.fatherName', { label: [/father|guardian/], attr: [/father|guardian/], not: [/occupation|phone|mobile|contact|email|income|profession/] }),
    R('personal.motherName', { label: [/mother/], attr: [/mother/], not: [/occupation|phone|mobile|contact|email|income|profession|tongue/] }),
    R('fullName', { ac: ['name'], label: [/^(your |full |candidate |candidates |applicant |applicants |legal )?name( as per .*)?$|\bfull ?name\b|candidate ?name|applicant ?name|name of (the )?(candidate|applicant)|name as per/], attr: [/^(full ?)?name$|\bfull ?name\b|candidate ?name|applicant ?name|\byour ?name\b/], not: [/father|mother|guardian|company|college|school|universit|institut|employer|organi[sz]ation|referr|user ?name|spouse|nominee|board|degree|file|project|manager|first|last|middle|sur ?name|nick|preferred|reference|emergency|bank|branch|hr\b|recruiter/] }),

    // Personal
    R('personal.gender', { ac: ['sex'], label: [/\bgender\b|\bsex\b/], attr: [/\bgender\b|\bsex\b/], not: [/pronoun|identity.*lgbt|orientation/] }),
    R('personal.dob', { ac: ['bday'], label: [/date of birth|\bdob\b|birth ?date|\bbirthday\b|born on/], attr: [/\bdob\b|birth ?date|date ?of ?birth|\bbday\b|birthday/] }),
    R('age', { label: [/^age\b|\byour age\b|^age in years|current age/], attr: [/^age$/], not: [/wage|page|stage|image|usage|language/] }),
    R('personal.maritalStatus', { label: [/marital/], attr: [/marital/] }),
    R('personal.nationality', { label: [/nationality|citizenship/], attr: [/nationality|citizenship/], not: [/dual|other than|visa/] }),
    R('personal.category', { label: [/\bcategory\b|\bcaste\b|reservation|social category/], attr: [/\bcategory\b|\bcaste\b/], not: [/job|role|position|post|skill|industry|function|product|vehicle|license|interest|department|work/] }),
    R('personal.pwd', { label: [/disab|\bpwd\b|\bpwbd\b|physically (handicapped|challenged)|differently ?abled|special(ly)? abled/], attr: [/disab|\bpwd\b|handicap/] }),
    R('personal.languages', { label: [/languages? (known|spoken|proficien)|\blanguages\b|which languages/], attr: [/\blanguages\b/], not: [/programming|coding|prefer/] }),

    // Contact
    R('countryCode', { ac: ['tel-country-code'], label: [/country ?code|dial(l)?ing ?code|\bisd\b|phone code|calling code/], attr: [/country ?code|dial ?code|\bisd\b|phone ?code|calling ?code/], not: [/\bwith\b|number|\bno\b|mobile no|phone no/] }),
    R('contact.email', { ac: ['email'], type: ['email'], label: [/e ?mail/], attr: [/e ?mail/], not: [/alternate|alternative|secondary|other|referr|manager|supervisor|reference|referee|father|mother|guardian|personal email of|hr\b|recruiter/] }),
    R('contact.altPhone', { label: [/(alternate|alternative|secondary|other|alt|additional|second) (phone|mobile|contact|number|no)/], attr: [/(alternate|alternative|secondary|alt|other) ?(phone|mobile|contact|number)/] }),
    R('contact.phone', { ac: ['tel', 'tel-national', 'mobile'], type: ['tel'], label: [/\bphone\b|\bmobile\b|contact (no|number)|\bcell\b|whats ?app|\bmob\b|telephone|\bcontact\b/], attr: [/\bphone\b|\bmobile\b|\bmob\b|contact ?(no|number)|\bcell\b|whats ?app|\btel\b/], not: [/alternate|alternative|secondary|\bother\b|\balt\b|additional|emergency|landline|referr|supervisor|manager|reference|referee|father|mother|guardian|extension|\bext\b|office|otp|verify|email|pin ?code|zip|postal|device|phone type|type of phone/] }),
    R('phoneType', { kinds: ['select', 'radio', 'combobox'], label: [/phone (device )?type|device type|type of phone/], attr: [/phone ?(device ?)?type|device ?type/] }),
    R('contact.linkedin', { label: [/linked ?in/], attr: [/linked ?in/], ph: [/linkedin/] }),
    R('contact.github', { label: [/git ?hub/], attr: [/git ?hub/], ph: [/github/] }),
    R('contact.portfolio', { ac: ['url'], label: [/portfolio|personal (website|site|url)|\bwebsite\b|\bblog\b|other (link|url)|\burl\b|personal link/], attr: [/portfolio|website|\bblog\b|personal ?url/], not: [/linked ?in|git ?hub|company|employer|job|posting|twitter|facebook|instagram/] }),

    // Address
    R('permanentSame', { kinds: ['checkbox', 'radio', 'select'], label: [/same as (current|present|correspondence|communication|residential|above)|permanent address (is )?same|both addresses are same/] }),
    R('address.{addr}.line2', { ac: ['address-line2'], label: [/address ?line ?2|\bline ?2\b|apartment|suite|\barea\b|locality|landmark|address 2/], attr: [/address ?(line)? ?2|addr ?2|\bline ?2\b|locality|landmark/], not: [ADDR_NOT] }),
    R('address.{addr}.line1', { ac: ['street-address', 'address-line1'], label: [/address ?line ?1|\bline ?1\b|\bstreet\b|^address$|(residential|current|present|permanent|full|complete|correspondence|communication|mailing|postal|home|native|local) address|house|flat no|door no|^address\b/], attr: [/address ?(line)? ?1|addr ?1|street|^address$|\baddress\b|\baddr\b/], not: [ADDR_NOT, /line ?2|\bcity\b|\bstate\b|pin ?code|\bzip\b|postal code|country|same as|proof/] }),
    R('address.{addr}.district', { label: [/\bdistrict\b/], attr: [/district/] }),
    R('address.{addr}.city', { ac: ['address-level2'], label: [/\bcity\b|\btown\b|city of residence|^location$|\bresiding\b/], attr: [/\bcity\b|\btown\b/], not: [/preferred|birth|college|work location|job location|desired|relocat|willing|ethnic/] }),
    R('address.{addr}.state', { ac: ['address-level1'], label: [/\bstate\b|\bprovince\b|\bregion\b/], attr: [/\bstate\b|province/], not: [/statement|status|united states|state your|please state|marital|state of mind|\bstated\b/] }),
    R('address.{addr}.pin', { ac: ['postal-code'], label: [/pin ?code|\bpin\b|postal|\bzip\b|post code|postcode/], attr: [/pin ?code|\bpin\b|\bzip\b|postal|post ?code/], not: [/spin|pinterest|pinned|\bpin ?(number)? ?(for|of) (atm|card)/] }),
    R('address.{addr}.country', { ac: ['country', 'country-name'], label: [/\bcountry\b/], attr: [/\bcountry\b/], not: [/code|countries|visited|citizenship|nationality|dial/] }),

    // Career
    R('career.status', { kinds: ['select', 'radio', 'combobox'], label: [/\bfresher\b|experience (level|status|type)|are you experienced|work status|candidate type|professional status|employment status/], attr: [/fresher|exp(erience)? ?(level|status|type)/] }),
    R('career.exp', { label: [/total (work |relevant |it |professional )?experience|years of (work |relevant |professional )?experience|experience in (years|months)|work experience \(?(years|yrs|in)|relevant experience|how many years|\bexp(erience)?\b ?\(?(years|yrs|months)|^experience$|^total exp|overall experience|\bexperience\b ?\(?yrs/], attr: [/total ?exp|exp(erience)? ?(years|yrs|months)|years ?of ?exp|\bexp ?yr/], not: [/describe|detail|summary|company|letter|certificate|employer|domain|tell us|share|previous|role|job title|desc/] }),
    R('career.currentCompany', { ac: ['organization'], label: [/current (company|employer|organi[sz]ation)|present (company|employer|organi[sz]ation)|company name|employer name|^employer$|organi[sz]ation name|^company$|^organization$|current workplace|where do you (currently )?work/], attr: [/current ?(company|employer|org)|company ?name|employer ?name|\bemployer\b|^org$|\borg\b/], not: [/previous|past|last|college|school|universit|referr|dream|applying|position|title|role|address|city|location/] }),
    R('career.currentTitle', { ac: ['organization-title'], label: [/current (designation|role|title|position|job title)|\bdesignation\b|^job title$|^title$|^role$|^current role|present (designation|role|position)/], attr: [/current ?(designation|title|role|position)|designation|job ?title/], not: [/applying|applied|apply|desired|preferred|previous|position applied|which role|interested|salutation/] }),
    R('career.currentCity', { label: [/current (city|location)|present (city|location)|where (are you|do you) (currently )?(based|located|live)|current work location|current place/], attr: [/current ?(city|location)/], not: [/preferred|address/] }),
    R('career.preferredLocations', { label: [/preferred (job |work )?(locations?|city|cities)|location preference|desired location|willing to work (in|at|from)|choice of location|preferred place/], attr: [/pref(erred)? ?(location|city)/] }),
    R('career.expectedCtc', { label: [/expected (ctc|salary|package|compensation|annual|pay|stipend)|\bectc\b|desired (salary|ctc|compensation|package)|salary expectation|expected (salary )?(in lpa|lpa)|expectation.*(salary|ctc)/], attr: [/expected ?(ctc|salary|package|comp)|\bectc\b|desired ?salary|exp ?ctc/] }),
    R('career.currentCtc', { label: [/current (ctc|salary|package|compensation|annual|fixed|pay|stipend)|present (ctc|salary)|\bcctc\b|last drawn|^ctc$|current annual|existing (ctc|salary)|\bctc\b/], attr: [/current ?(ctc|salary|package|comp)|\bcctc\b|\bctc\b/], not: [/expected|desired|expectation|\bectc\b/] }),
    R('career.noticeDays', { label: [/notice period|how soon can you join|when can you join|availability to join|joining time|days to join|notice\b|time to join|serving notice/], attr: [/notice/], not: [/last working|lwd|date/] }),
    R('career.lastWorkingDay', { label: [/last working (day|date)|\blwd\b|relieving date/], attr: [/\blwd\b|last ?working/] }),
    R('career.earliestJoin', { label: [/earliest (start|joining|join) date|date of joining|available (from|to start)|\bstart date\b|joining date|when can you start|availability date|available start|expected (date of )?joining/], attr: [/join(ing)? ?date|start ?date|doj\b|available ?from/], not: [/end|birth|graduat|education|course/], noEduContext: true }),
    R('career.relocate', { label: [/relocat/], attr: [/relocat/] }),
    R('career.workMode', { label: [/work (mode|preference|arrangement|model|setup)|preferred (work )?(mode|model)|(remote|hybrid|on ?site|wfo|wfh).*(prefer|comfortable|open|okay|ok)|comfortable (working|with).*(office|on ?site|wfo)|work from office/], attr: [/work ?mode|work ?pref/] }),
    R('career.headline', { label: [/headline|profile title|professional title|resume title|career objective title/], attr: [/headline/] }),
    R('career.summary', { label: [/\bsummary\b|about (you|yourself|me)|tell us (about|a bit about) yourself|profile summary|introduce yourself|\bbio\b|career objective|\bobjective\b|describe yourself/], attr: [/summary|about ?me|\bbio\b|objective/], not: [/experience summary of|project/] }),

    // Skills
    R('skills.list', { label: [/\bskills?\b|key ?skills|tech(nical)? ?stack|technologies|tools (you know|known)|skill ?set|expertise/], attr: [/\bskills?\b|tech ?stack|technolog/], not: [/soft skills?|language|rate your|years|level|proficiency in (\w+)$/] }),
    R('skills.certifications', { label: [/certification/], attr: [/certification/] }),

    // Screening
    R('other.howHeard', { label: [/how did you (hear|come to know|find|learn|get to know)|where did you (hear|find|see|learn)|source of (application|information|this job)|^source$|job source|referral source|how do you know about/], attr: [/how ?(did ?you)? ?hear|\bsource\b|heard ?about/] }),
    R('other.referral', { label: [/referr(ed|al) by|referr(er|al) name|employee referral|referral (code|id|name)|were you referred|name of (the )?referr|referred\b/], attr: [/referr/] }),
    R('other.workedBefore', { label: [/(previously|ever|already|before) (worked|been employed|employed|applied)|(worked|employed) (with|for|at) (us|this|the company)|ex ?employee|former employee|have you (worked|applied).*(before|previously|in the past)/] }),
    R('other.relativesHere', { label: [/relative|family member.*(work|employ)|friends? .*(work|employ).*(here|company|us)|related to (any|an) employee/] }),
    R('other.bondOk', { label: [/\bbond\b|service agreement|service commitment/] }),
    R('other.travelOk', { label: [/willing(ness)? to travel|open to travel|ok(ay)? (with|to) travel|travel (required|requirements|readiness)|comfortable (with )?travel/] }),
    R('other.shiftsOk', { label: [/\bshifts?\b|night shift|rotational|\bus shift|uk shift/] }),
    R('other.passport', { kinds: ['select', 'radio', 'checkbox', 'combobox'], label: [/passport/] }),
    R('other.laptop', { label: [/\blaptop\b|own (a )?(computer|pc|system)|internet connection|broadband/] })
  ];

  var WORK_SEC = /work experience|employment|\bexperience\b|work history|professional experience|career history|previous (job|company|employer)|job history|internships?|where have you worked|places you('ve| have) worked/;
  var EDU_SEC = /education|academic|qualification|schooling|where (have|did) you stud|schools? attended|colleges? attended/;
  function isWorkContext(d) {
    var t = lower([d.section, d.legend].join(' '));
    return WORK_SEC.test(t) && !EDU_SEC.test(t);
  }
  function isEduContext(d) { return EDU_SEC.test(lower([d.section, d.legend].join(' '))); }

  // Fields whose meaning depends on the block they sit in (work-history entries, education
  // entries without a 10th/12th/UG/PG marker, Workday-style From/To dates).
  function contextKey(d, L) {
    if (d.kind === 'file') return null;
    // "Start Date (Month / Day / Year)", "From (MM/YYYY)": the format hint is not part of the meaning
    var Lf = norm(String(d.label || '').replace(/\([^)]*\)/g, ' '));
    if (Lf && Lf !== L) { var r = contextKey(Object.assign({}, d, { label: String(d.label).replace(/\([^)]*\)/g, ' ') }), Lf); if (r) return r; }
    if (isWorkContext(d)) {
      // where that job was, not where you live
      if (/^(job |work |company |employer |employment |organi[sz]ation )?country( region)?$/.test(L)) return { key: 'exp.country', score: 80 };
      if (/^(job |work |company |employer |employment |organi[sz]ation )?(state|province|state province|state region|region)$/.test(L)) return { key: 'exp.state', score: 80 };
      if (/^(job |work |company |employer |employment |organi[sz]ation )?(city|town|city town)$/.test(L)) return { key: 'exp.city', score: 80 };
      if (d.kind === 'checkbox' && /current(ly)? (work|working|employed|job)|i (currently )?work here|present|till date|still work/.test(L)) return { key: 'exp.current', score: 85 };
      // a Yes / No question in the job's row ("Current Position?")
      if ((d.kind === 'select' || d.kind === 'radio' || d.kind === 'combobox') && /^(is this (your )?)?(current|present) (position|job|role|employer|company|employment)\s*\??$|^(do you |i )?currently work here\s*\??$/.test(L)) return { key: 'exp.current', score: 85 };
      if (/^(job |position |role )?title$|^designation$|^role$|^position$|job title|designation/.test(L) && !/applying|applied/.test(L)) return { key: 'exp.title', score: 85 };
      if (/^company$|company( name)?$|^employer( name)?$|organi[sz]ation( name)?$/.test(L)) return { key: 'exp.company', score: 85 };
      if (/^(job |work |company |employer |employment |organi[sz]ation )?location$/.test(L)) return { key: 'exp.location', score: 80 };
      if (/^(from|start|start date|from date|joining date|date of joining|start month|start year)$/.test(L)) return { key: 'exp.start', score: 85 };
      if (/^(to|end|end date|to date|till|relieving date|leaving date|end month|end year)$/.test(L)) return { key: 'exp.end', score: 85 };
      if (/description|responsibilit|role summary|achievements|what did you do|job duties/.test(L) && d.kind === 'textarea') return { key: 'exp.description', score: 80 };
    }
    if (isEduContext(d) && !levelIn(d.label) && !levelIn(d.section) && !levelIn(d.legend)) {
      if (/^(from|start|start date|start year|from year)$/.test(L)) return { key: 'edu.auto.startYear', score: 80 };
      if (/^(to|end|end date|end year|to year|actual or expected|expected|graduation date|completion date)/.test(L)) return { key: 'edu.auto.year', score: 80 };
      if (/^(overall )?(result|gpa|grade|score)/.test(L)) return { key: 'edu.auto.score', score: 80 };
      if (/field of study|^major$|^discipline$/.test(L)) return { key: 'edu.auto.branch', score: 80 };
      if (/^(school |college |institution |institute |university )?country( region)?$/.test(L)) return { key: 'edu.auto.country', score: 80 };
    }
    // "Most recent or current education" Yes / No in one education entry's form
    if (isEduContext(d) && /most recent|current education|latest education|highest (education|qualification)\??$/.test(L) && (d.kind === 'radio' || d.kind === 'select' || d.kind === 'combobox' || d.kind === 'checkbox')) return { key: 'edu.auto.isLatest', score: 80 };
    // a plain "Degree" in one education entry's form (Oracle): that entry's degree, not always the UG one
    // ("degree" alone reads as a UG marker, so this skips the label check above)
    if (isEduContext(d) && !levelIn(d.section) && !levelIn(d.legend) && /^(degree|degree type|type of degree|degree level|level of degree|qualification)$/.test(L) && d.kind !== 'checkbox') return { key: 'edu.auto.degree', score: 80 };
    return null;
  }

  function isDialList(opts) {
    var real = (opts || []).filter(function (o) { return o && String(o.text || '').trim(); });
    if (real.length < 10) return false;
    var dial = real.filter(function (o) { return /\+\s?\d{1,4}\b/.test(o.text); }).length;
    return dial / real.length >= 0.6;
  }

  function acTokens(ac) { return lower(ac).split(' ').filter(Boolean); }

  // Returns { key, score } or null.
  function classify(d) {
    if (d.kind === 'file' || d.kind === 'button') return null;
    var L = norm(d.label), A = norm((d.name || '') + ' ' + (d.id || '') + ' ' + (d.attrs || '')), P = norm(d.placeholder);
    var Lraw = lower(d.label);
    var ctxKey = contextKey(d, L);
    if (ctxKey) return ctxKey;
    // A dropdown of dialling codes next to the phone box ("India (+91)", "+1 United States"),
    // often with no label of its own.
    if (d.kind === 'select' && isDialList(d.options)) return { key: 'countryCode', score: 70 };
    // ...or a picker whose id says so, labelled only by the shared "Phone Number" (Oracle:
    // id="country-codes-dropdownphoneNumber", read aloud as "Country code Phone Number")
    if (d.kind !== 'textarea' && d.inputType !== 'tel' && /country[\s_-]?codes?|dial(l?ing)?[\s_-]?code|calling[\s_-]?code|\bisd[\s_-]?code/i.test((d.id || '') + ' ' + (d.name || '') + ' ' + (d.attrs || ''))) return { key: 'countryCode', score: 72 };
    if (/^(name )?prefix$|salutation|honorific|^title$|^name title$/.test(L) && d.kind !== 'textarea') {
      var hasMr = (d.options || []).some(function (o) { return /^(mr|ms|mrs|miss|dr)\.?$/i.test(String(o.text || '').trim()); });
      // A "Title" dropdown in the personal details (Oracle's search box shows no options until opened)
      var namePicker = d.kind === 'combobox' && /^title$/.test(L) && !/experience|employment|employer|job|work|position|career/i.test(d.section || '');
      if (!/title/.test(L) || hasMr || namePicker) return { key: 'personal.prefix', score: 75 };
    }
    var all = L + ' | ' + A + ' | ' + P;
    var ac = acTokens(d.autocomplete);
    var best = null;
    var lvl = null, lvlChecked = false;

    for (var i = 0; i < RULES.length; i++) {
      var r = RULES[i];
      if (r.kinds && r.kinds.indexOf(d.kind) === -1) continue;
      if (r.not && any(r.not, all)) continue;
      var score = 0;
      if (r.ac && ac.length) {
        for (var a = 0; a < r.ac.length; a++) if (ac.indexOf(r.ac[a]) !== -1) score = 100;
      }
      if (r.type && r.type.indexOf(d.inputType) !== -1) score = Math.max(score, 50);
      if (r.label && L && any(r.label, L)) score = Math.max(score, L.length <= 40 ? 70 : 60);
      if (r.attr && A && any(r.attr, A)) score = Math.max(score, score >= 60 ? score + 5 : 45);
      if (r.ph && P && any(r.ph, P)) score = Math.max(score, 35);
      if (r.label && !L && P && any(r.label, P)) score = Math.max(score, 50); // placeholder-as-label forms
      if (score < 35) continue;

      var key = r.key;
      if (key.indexOf('{lvl}') !== -1) {
        if (!lvlChecked) { lvl = detectLevel(d); lvlChecked = true; }
        if (r.eduNeedsLevel && !lvl) continue;
        if (r.strongLevel && !(lvl && lvl.strong)) continue;
        var level = lvl ? lvl.level : 'auto';
        if (r.eduLevels && level !== 'auto' && r.eduLevels.indexOf(level) === -1) continue;
        if (key === 'edu.{lvl}.school' && level === 'auto' && /\bschool\b/.test(Lraw) && !/college|institut|universit/.test(Lraw) && !isEduContext(d)) continue;
        key = key.replace('{lvl}', level);
        if (!lvl) score -= 5; // generic education fields rank below specific matches
        else if (!lvl.strong) score -= 10;
      }
      if (r.noEduContext) {
        if (!lvlChecked) { lvl = detectLevel(d); lvlChecked = true; }
        if (lvl && lvl.strong) continue;
      }
      if (key.indexOf('{addr}') !== -1) key = key.replace('{addr}', addressKind(d));
      if (!best || score > best.score) best = { key: key, score: score };
      if (score >= 100) break;
    }
    // A bare "Category" is the reservation category only when its own choices say so (General / OBC /
    // SC / ST...). Elsewhere it means something else (a disability category, a job category); a search
    // box that shows no choices yet is left alone rather than typed "General" into.
    if (best && best.key === 'personal.category' && !/caste|reservation|social category|communit/.test(L + ' ' + A) && !reservationChoices(d.options)) return null;
    return best;
  }
  function reservationChoices(opts) {
    var n = (opts || []).filter(function (o) { return /^(general|gen|ur|unreserved|open|oc|obc\b.*|sc|st|ews|bc|mbc|scheduled (caste|tribe)s?|other backward class(es)?)$/.test(norm(o.text)); }).length;
    return n >= 2;
  }

  // ---------- safety ----------
  var SENSITIVE = /aadha?a?r|\bpan\b|pan (card|no|number)|passport (no|number|num)|\bbank\b|account (no|number)|\bifsc\b|password|passcode|\botp\b|captcha|\bcvv\b|card number|security code|signature|\bssn\b|\bupi\b|\buan\b|pf number|\besic\b|voter id|driving licen[cs]e (no|number)/;
  function isSensitive(d) {
    return SENSITIVE.test(norm(d.label) + ' | ' + norm((d.name || '') + ' ' + (d.id || '')) + ' | ' + norm(d.placeholder)) || d.inputType === 'password';
  }
  function looksLikeQuestion(d) {
    if (d.kind === 'textarea') return true;
    if (d.options && d.options.length) return true;
    var l = String(d.label || '').trim();
    return l.length >= 18 || /\?$/.test(l);
  }

  // ---------- formatting ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function monthNum(m) {
    if (!filled(m)) return 0;
    var n = parseInt(m, 10);
    if (n >= 1 && n <= 12) return n;
    var t = lower(m).slice(0, 3);
    for (var i = 0; i < 12; i++) if (MONTHS[i].toLowerCase().slice(0, 3) === t) return i + 1;
    return 0;
  }
  function parseISODate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ''));
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }
  function addDays(days) {
    var t = new Date(); t.setDate(t.getDate() + (parseInt(days, 10) || 0));
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
  }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function formatDate(iso, d) {
    var p = parseISODate(iso);
    if (!p) return '';
    if (d.inputType === 'date') return iso.slice(0, 10);
    if (d.inputType === 'month') return iso.slice(0, 7);
    var hint = lower((d.placeholder || '') + ' ' + (d.pattern || '') + ' ' + (d.label || ''));
    var sepM = /(dd|mm|yyyy)([\/\-. ])/.exec(hint);
    var sep = sepM ? sepM[2] : '/';
    if (/yyyy.?mm.?dd/.test(hint)) return p.y + sep + pad(p.m) + sep + pad(p.d);
    if (/mm.?dd.?yyyy/.test(hint)) return pad(p.m) + sep + pad(p.d) + sep + p.y;
    if (/dd.?mmm.?yyyy|dd ?mon/.test(hint)) return pad(p.d) + '-' + MONTHS[p.m - 1].slice(0, 3) + '-' + p.y;
    return pad(p.d) + sep + pad(p.m) + sep + p.y; // Indian default dd/mm/yyyy
  }

  function truncate(v, d) {
    var s = String(v);
    if (d.maxLength && d.maxLength > 0 && s.length > d.maxLength) {
      s = s.slice(0, d.maxLength);
      var cut = s.lastIndexOf(' ');
      if (cut > d.maxLength * 0.7 && d.kind === 'textarea') s = s.slice(0, cut);
    }
    return s;
  }

  function num(v) { var n = parseFloat(String(v).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? null : n; }
  function round(n, dp) { var f = Math.pow(10, dp); return Math.round(n * f) / f; }
  function hasYesNoOptions(d) {
    if (!d.options || !d.options.length) return false;
    var yes = 0, no = 0;
    d.options.forEach(function (o) { var t = norm(o.text || o.value); if (/^(yes|y|true)\b/.test(t)) yes++; if (/^(no|n|false)\b/.test(t)) no++; });
    return yes > 0 && no > 0;
  }
  function yesNo(v) { return v === true || /^(yes|y|true|1)$/i.test(String(v).trim()) ? 'Yes' : 'No'; }

  var GENDER = { Male: ['Male', 'M', 'Man'], Female: ['Female', 'F', 'Woman'], Other: ['Other', 'Others', 'Non-binary', 'Transgender'], 'Prefer not to say': ['Prefer not to say', 'Prefer not to disclose', 'Decline to self-identify', 'I do not wish to answer', 'Not disclosed'] };
  var CATEGORY = { General: ['General', 'GEN', 'UR', 'Unreserved', 'Open', 'OC', 'GM', 'GN'], OBC: ['OBC', 'OBC-NCL', 'OBC (NCL)', 'Other Backward Class', 'BC'], SC: ['SC', 'Scheduled Caste'], ST: ['ST', 'Scheduled Tribe'], EWS: ['EWS', 'Economically Weaker Section'], 'Prefer not to say': ['Prefer not to say', 'Not disclosed'] };
  var MARITAL = { Single: ['Single', 'Unmarried', 'Never married'], Married: ['Married'], Divorced: ['Divorced', 'Separated'], Widowed: ['Widowed', 'Widow', 'Widower'] };
  var WORKMODE = { Any: ['Any', 'Flexible', 'Open to all', 'All', 'Hybrid'], 'On-site': ['On-site', 'Onsite', 'Office', 'Work from office', 'WFO', 'In-office'], Hybrid: ['Hybrid', 'Flexible'], Remote: ['Remote', 'Work from home', 'WFH'] };

  // Big Indian cities → state, so a job's "State" can be filled from "Bengaluru".
  var CITY_STATE = {
    'chennai': 'Tamil Nadu', 'coimbatore': 'Tamil Nadu', 'madurai': 'Tamil Nadu', 'trichy': 'Tamil Nadu', 'tiruchirappalli': 'Tamil Nadu', 'salem': 'Tamil Nadu', 'hosur': 'Tamil Nadu',
    'bengaluru': 'Karnataka', 'bangalore': 'Karnataka', 'mysuru': 'Karnataka', 'mysore': 'Karnataka', 'mangaluru': 'Karnataka', 'mangalore': 'Karnataka', 'hubli': 'Karnataka',
    'mumbai': 'Maharashtra', 'navi mumbai': 'Maharashtra', 'thane': 'Maharashtra', 'pune': 'Maharashtra', 'nagpur': 'Maharashtra', 'nashik': 'Maharashtra',
    'hyderabad': 'Telangana', 'secunderabad': 'Telangana', 'warangal': 'Telangana',
    'delhi': 'Delhi', 'new delhi': 'Delhi', 'gurgaon': 'Haryana', 'gurugram': 'Haryana', 'faridabad': 'Haryana',
    'noida': 'Uttar Pradesh', 'greater noida': 'Uttar Pradesh', 'ghaziabad': 'Uttar Pradesh', 'lucknow': 'Uttar Pradesh', 'kanpur': 'Uttar Pradesh', 'varanasi': 'Uttar Pradesh',
    'kolkata': 'West Bengal', 'ahmedabad': 'Gujarat', 'gandhinagar': 'Gujarat', 'surat': 'Gujarat', 'vadodara': 'Gujarat',
    'jaipur': 'Rajasthan', 'kochi': 'Kerala', 'cochin': 'Kerala', 'thiruvananthapuram': 'Kerala', 'trivandrum': 'Kerala', 'kozhikode': 'Kerala',
    'chandigarh': 'Chandigarh', 'mohali': 'Punjab', 'indore': 'Madhya Pradesh', 'bhopal': 'Madhya Pradesh', 'bhubaneswar': 'Odisha',
    'visakhapatnam': 'Andhra Pradesh', 'vizag': 'Andhra Pradesh', 'vijayawada': 'Andhra Pradesh', 'patna': 'Bihar', 'guwahati': 'Assam',
    'goa': 'Goa', 'panaji': 'Goa', 'dehradun': 'Uttarakhand', 'ranchi': 'Jharkhand', 'raipur': 'Chhattisgarh', 'puducherry': 'Puducherry', 'pondicherry': 'Puducherry'
  };
  var ABROAD = { 'usa': 'United States', 'united states': 'United States', 'us': 'United States', 'uk': 'United Kingdom', 'united kingdom': 'United Kingdom', 'london': 'United Kingdom',
    'singapore': 'Singapore', 'dubai': 'United Arab Emirates', 'uae': 'United Arab Emirates', 'germany': 'Germany', 'canada': 'Canada', 'australia': 'Australia', 'remote': '' };
  // Where a job was: from its "location" text ("Chennai", "Bengaluru, Karnataka", "Remote").
  function jobPlace(en, p) {
    var raw = String(en.location || '');
    if (!filled(raw) && en.current) raw = (p.address && p.address.current && p.address.current.city) || '';
    var parts = raw.split(/[,|\/]/).map(function (x) { return x.trim(); }).filter(Boolean);
    var res = { city: '', state: '', country: ['India', 'IN', 'IND'] };
    var states = (RF.profile && RF.profile.STATES) || [];
    parts.forEach(function (part) {
      var lp = part.toLowerCase();
      if (ABROAD[lp] !== undefined) { if (ABROAD[lp]) res.country = [ABROAD[lp]]; return; }
      if (/^india$/.test(lp)) return;
      var st = states.filter(function (s) { return s[0].toLowerCase() === lp || s[1].toLowerCase() === lp; })[0];
      if (st) { res.state = st[0]; return; }
      if (!res.city) res.city = part;
    });
    if (!res.state && res.city && CITY_STATE[res.city.toLowerCase()]) res.state = CITY_STATE[res.city.toLowerCase()];
    if (res.country[0] !== 'India') res.state = res.state && CITY_STATE[res.city.toLowerCase()] ? '' : res.state;
    return res;
  }

  function stateCandidates(name) {
    if (!filled(name)) return [];
    var out = [name];
    var states = (RF.profile && RF.profile.STATES) || [];
    states.forEach(function (s) { if (s[0].toLowerCase() === String(name).toLowerCase()) out.push(s[1]); });
    if (/^odisha$/i.test(name)) out.push('Orissa');
    if (/^telangana$/i.test(name)) out.push('TG');
    if (/^delhi$/i.test(name)) out.push('New Delhi', 'NCT of Delhi');
    if (/^puducherry$/i.test(name)) out.push('Pondicherry');
    if (/^uttarakhand$/i.test(name)) out.push('UA', 'Uttaranchal');
    return out;
  }

  function addrOf(p, kind) {
    var a = p.address || {};
    if (kind === 'permanent' && a.permanentSame !== 'No') return a.current || {};
    return a[kind] || {};
  }
  function fullAddress(x) {
    var parts = [x.line1, x.line2, x.city, x.district, x.state].filter(filled);
    var s = parts.join(', ');
    if (filled(x.pin)) s += ' - ' + x.pin;
    return s;
  }

  var DEGREE_SYN = {
    pg: ["Master's Degree", 'Masters', 'Master', 'Post Graduate', 'Postgraduate', 'PG'],
    ug: ["Bachelor's Degree", 'Bachelors', 'Bachelor', 'Graduate', 'Under Graduate', 'UG'],
    diploma: ['Diploma'],
    hsc: ['Higher Secondary', 'High School', '12th', 'HS', 'Class XII', 'HSC', 'Intermediate', 'Senior Secondary', 'High School Diploma'],
    ssc: ['Secondary', 'High School', '10th', 'Class X', 'SSC', 'Matriculation', 'HS']
  };
  // Sites list degrees either way: "B.Tech" on one, "Bachelor of Technology" or just "Bachelor's" on another.
  // Each degree's other spellings (first = full name); B.Tech and B.E are taken as each other's nearest.
  var DEGREE_FORMS = {
    btech: ['Bachelor of Technology', 'B.Tech', 'BTech', 'B Tech', 'B.E', 'BE', 'Bachelor of Engineering'],
    be: ['Bachelor of Engineering', 'B.E', 'BE', 'B.Tech', 'Bachelor of Technology'],
    bsc: ['Bachelor of Science', 'B.Sc', 'BSc'], bca: ['Bachelor of Computer Applications', 'BCA'],
    bcom: ['Bachelor of Commerce', 'B.Com', 'BCom'], ba: ['Bachelor of Arts', 'B.A', 'BA'],
    bba: ['Bachelor of Business Administration', 'BBA'], barch: ['Bachelor of Architecture', 'B.Arch'],
    bpharm: ['Bachelor of Pharmacy', 'B.Pharm'], bdes: ['Bachelor of Design', 'B.Des'],
    mtech: ['Master of Technology', 'M.Tech', 'MTech', 'M Tech', 'M.E', 'ME', 'Master of Engineering'],
    me: ['Master of Engineering', 'M.E', 'ME', 'M.Tech', 'Master of Technology'],
    msc: ['Master of Science', 'M.Sc', 'MSc'], mca: ['Master of Computer Applications', 'MCA'],
    mcom: ['Master of Commerce', 'M.Com', 'MCom'], ma: ['Master of Arts', 'M.A', 'MA'],
    mba: ['Master of Business Administration', 'MBA'], phd: ['Doctor of Philosophy', 'PhD', 'Ph.D']
  };
  function degreeKey(deg) {
    var k = norm(deg).replace(/\s+/g, '');
    if (DEGREE_FORMS[k]) return k;
    for (var x in DEGREE_FORMS) if (norm(DEGREE_FORMS[x][0]).replace(/\s+/g, '') === k) return x;
    return null;
  }
  // The profile's degree as written first, then its full name / short form, then the level word
  // ("Bachelor") a search box can list everything under, then the generic level answers.
  function degreeCandidates(deg, lv) {
    var syn = DEGREE_SYN[lv] || [];
    if (!filled(deg)) return syn;
    var own = String(deg).replace(/\s*\/\s*.*/, '');
    var k = degreeKey(own), forms = k ? DEGREE_FORMS[k] : [];
    var level = /^b|bachelor/i.test(k || own) ? 'Bachelor' : /^m|master/i.test(k || own) ? 'Master' : /^ph|doctor/i.test(k || own) ? 'Doctorate' : '';
    var list = [deg, own, forms[0], level].concat(forms.slice(1), [String(own).replace(/\./g, '')], syn);
    var seen = {};
    return list.filter(function (v) { var n = norm(v); if (!filled(v) || seen[n]) return false; seen[n] = true; return true; });
  }
  // Education levels the user filled, highest first — entry #1 on a form gets the highest.
  function filledLevels(p) {
    return ['pg', 'ug', 'diploma', 'hsc', 'ssc'].filter(function (l) {
      var e = (p.edu || {})[l] || {};
      return filled(e.school) || filled(e.degree) || filled(e.year);
    });
  }
  // Work history, current job first, then most recent; falls back to the career section.
  function experienceEntries(p) {
    var list = (p.experience || []).filter(function (e) { return e && (filled(e.company) || filled(e.title)); }).slice();
    list.sort(function (a, b) { return (b.current ? 1 : 0) - (a.current ? 1 : 0) || String(b.start || '').localeCompare(String(a.start || '')); });
    var c = p.career || {};
    if (filled(c.currentCompany) && !list.some(function (e) { return lower(e.company) === lower(c.currentCompany); })) {
      list.unshift({ company: c.currentCompany, title: c.currentTitle, location: c.currentCity || (p.address && p.address.current && p.address.current.city), current: true, start: '', end: '', description: '' });
    }
    return list;
  }
  // 'YYYY-MM' -> form format (month input, date input, MM/YYYY text...)
  function formatMonth(ym, d) {
    if (!filled(ym)) return '';
    var mm = /^(\d{4})-(\d{2})/.exec(ym);
    if (!mm) return String(ym);
    if (d.inputType === 'month') return mm[1] + '-' + mm[2];
    if (d.inputType === 'date') return mm[1] + '-' + mm[2] + '-01';
    var hint = lower((d.placeholder || '') + ' ' + (d.label || ''));
    if (/dd/.test(hint)) return formatDate(mm[1] + '-' + mm[2] + '-01', d);
    if (/yyyy.?mm/.test(hint)) return mm[1] + '-' + mm[2];
    return mm[2] + '/' + mm[1];
  }

  // Parse common date strings into parts.
  function parseAnyDate(s) {
    s = String(s || '').trim();
    var m;
    if ((m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(s))) return { y: +m[1], m: +m[2], d: m[3] ? +m[3] : null };
    if ((m = /^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})$/.exec(s))) return { y: +m[3], m: +m[2], d: +m[1] };
    if ((m = /^(\d{1,2})[\/\-. ](\d{4})$/.exec(s))) return { y: +m[2], m: +m[1], d: null };
    if ((m = /^(\d{4})$/.exec(s))) return { y: +m[1], m: null, d: null };
    return null;
  }
  // Candidate values for one part (day / month / year) of a split date field.
  function datePartValues(value, part) {
    var p = parseAnyDate(value);
    if (!p) return [];
    if (part === 'year') return p.y ? [String(p.y), String(p.y).slice(2)] : [];
    if (part === 'month') return p.m ? [pad(p.m), String(p.m), MONTHS[p.m - 1], MONTHS[p.m - 1].slice(0, 3)] : [];
    if (part === 'day') return p.d ? [pad(p.d), String(p.d)] : [];
    return [];
  }

  // Resolve value for a classified field. Returns { values: [candidates...], numeric?: {n, unit} } or null.
  function resolve(key, d, p, ctx) {
    ctx = ctx || {};
    var get = function (path) { return RF.profile.getPath(p, path); };
    var L = lower(d.label + ' ' + (d.placeholder || ''));
    var opts = d.options && d.options.length;
    var boolish = d.kind === 'checkbox' || hasYesNoOptions(d);
    var out = function (vals, numeric) {
      vals = (Array.isArray(vals) ? vals : [vals]).filter(filled).map(function (v) { return truncate(v, d); });
      return vals.length || numeric ? { values: vals, numeric: numeric } : null;
    };
    var m;

    if (key === 'fullName') return out(RF.profile.fullName(p));
    if (key === 'phoneType') return out(['Mobile', 'Mobile Phone', 'Cell', 'Personal']);
    m = /^exp\.(\w+)$/.exec(key);
    if (m) {
      var entries = experienceEntries(p);
      var en = entries[d.groupIndex || 0];
      if (!en) return null;
      var f = m[1];
      if (f === 'current') return out(d.kind === 'checkbox' ? String(!!en.current) : en.current ? 'Yes' : 'No');
      if (f === 'start' || f === 'end') {
        if (f === 'end' && en.current) return opts && !d.datePart ? out(['Present', 'Current', 'Till date', 'Now']) : null;
        if (d.datePart) { var ym = /^(\d{4})-(\d{2})/.exec(en[f] || ''); return ym ? out(ym[1] + '-' + ym[2] + '-01') : null; }
        return out(formatMonth(en[f], d));
      }
      if (f === 'country' || f === 'state' || f === 'city') {
        var loc = jobPlace(en, p);
        if (f === 'country') return out(loc.country);
        if (f === 'state') return loc.state ? out(stateCandidates(loc.state)) : null;
        return loc.city ? out(loc.city) : null;
      }
      return out(en[f]);
    }
    if (key === 'age') {
      var dob = parseISODate(get('personal.dob'));
      if (!dob) return null;
      var now = new Date(), age = now.getFullYear() - dob.y - ((now.getMonth() + 1 < dob.m || (now.getMonth() + 1 === dob.m && now.getDate() < dob.d)) ? 1 : 0);
      return out(String(age), { n: age, unit: 'years' });
    }
    if (key === 'personal.dob') return out(formatDate(get('personal.dob'), d));
    if (key === 'personal.prefix') {
      var pf = get('personal.prefix') || ({ Male: 'Mr', Female: 'Ms' })[get('personal.gender')] || '';
      if (!pf) return null;
      return out(({ Mr: ['Mr.', 'Mr', 'Mister'], Ms: ['Ms.', 'Ms', 'Miss'], Mrs: ['Mrs.', 'Mrs'], Dr: ['Dr.', 'Dr', 'Doctor'], Mx: ['Mx.', 'Mx'] })[pf] || [pf]);
    }
    if (key === 'personal.gender') { var gv = get('personal.gender'); return out(GENDER[gv] || [gv]); }
    if (key === 'personal.category') { var cv = get('personal.category'); return out(CATEGORY[cv] || [cv]); }
    if (key === 'personal.maritalStatus') { var mv = get('personal.maritalStatus'); return out(MARITAL[mv] || [mv]); }
    if (key === 'personal.nationality') { var nv = get('personal.nationality') || 'Indian'; return out(/indian?/i.test(nv) ? ['Indian', 'India', 'IN'] : [nv]); }
    if (key === 'personal.pwd') return out(boolish ? yesNo(get('personal.pwd')) : get('personal.pwd') === 'Yes' ? 'Yes' : 'No');

    // a search box finds "India (+91)" by name; a plain list by its code
    if (key === 'countryCode') return out(d.prompt || d.kind === 'combobox' ? ['India', '+91', 'India (+91)', '+91 India'] : ['+91', '91', 'India (+91)', '+91 India', 'India', 'IN', 'IND']);
    if (key === 'contact.phone' || key === 'contact.altPhone') {
      var ph = String(get(key) || '').replace(/\D/g, '').slice(-10);
      if (!ph) return null;
      var wantsCode = /country code|with code|\+91|\+ ?country|international/.test(L) && !ctx.hasCountryCode;
      if (d.maxLength && d.maxLength >= 10 && d.maxLength <= 11) wantsCode = false;
      if (d.itiWidget) wantsCode = false;
      return out(wantsCode ? '+91' + ph : ph);
    }

    m = /^address\.(current|permanent)\.(\w+)$/.exec(key);
    if (m) {
      var ad = addrOf(p, m[1]), part = m[2];
      if (part === 'line1') {
        if (d.kind === 'textarea' || /full|complete|entire/.test(L) || (!ctx.hasCity && !ctx.hasPin)) return out(fullAddress(ad));
        if (!ctx.hasLine2 && filled(ad.line2)) return out([ad.line1, ad.line2].filter(filled).join(', '));
        return out(ad.line1);
      }
      if (part === 'state') return out(stateCandidates(ad.state));
      if (part === 'country') return out(/india/i.test(ad.country || 'India') ? ['India', 'IN', 'IND', 'Bharat'] : [ad.country]);
      if (part === 'pin') return out(String(ad.pin || '').replace(/\D/g, ''));
      if (part === 'city' && !filled(ad.city)) return null;
      return out(ad[part]);
    }
    if (key === 'permanentSame') {
      var same = get('address.permanentSame') !== 'No';
      return out(d.kind === 'checkbox' ? String(same) : same ? 'Yes' : 'No');
    }

    // Education
    m = /^edu\.(ssc|hsc|diploma|ug|pg|auto)\.(\w+)$/.exec(key);
    if (m) {
      var lv = m[1];
      if (lv === 'auto') {
        var lvls = filledLevels(p);
        lv = lvls[d.groupIndex || 0];
        if (!lv) return null;
      }
      var e = get('edu.' + lv) || {};
      var attr = m[2];
      if (attr === 'isLatest') { var top = filledLevels(p)[0] === lv; return out(d.kind === 'checkbox' ? String(top) : top ? ['Yes', 'True'] : ['No', 'False']); }
      if (attr === 'score') {
        var wantsCgpa = /cgpa|\bgpa\b|\bcpi\b|sgpa|out of 10|grade point/.test(L);
        var wantsPct = /percent|%/.test(L);
        var v = wantsCgpa ? e.cgpa : wantsPct ? e.percentage : (filled(e.percentage) ? e.percentage : e.cgpa);
        if (!filled(v) && wantsPct && filled(e.cgpa) && /convert|equivalent/.test(L)) v = round(parseFloat(e.cgpa) * 9.5, 2);
        return out(v, filled(v) ? { n: parseFloat(v), unit: 'score' } : undefined);
      }
      if (attr === 'year' || attr === 'startYear') {
        var y = e[attr];
        if (!filled(y)) return null;
        var mo = monthNum(e[attr === 'year' ? 'endMonth' : 'startMonth']); // optional, from Settings
        if (d.inputType === 'date') return out(y + '-' + pad(mo || 6) + '-01');
        if (d.inputType === 'month') return out(y + '-' + pad(mo || 6));
        if (d.datePart && mo) return out(y + '-' + pad(mo) + '-01'); // Month / Year boxes: both parts
        return out(String(y), { n: parseInt(y, 10), unit: 'year' });
      }
      if (attr === 'degree') {
        return out(degreeCandidates(e.degree, lv));
      }
      if (attr === 'country') { var ec = e.country || get('address.current.country') || 'India'; return out(/india/i.test(ec) ? ['India', 'IN', 'IND'] : [ec]); }
      if (attr === 'board') return out(filled(e.board) ? [e.board, String(e.board).replace(/\s*board$/i, ''), /state/i.test(e.board) ? 'State Board' : e.board] : []);
      return out(e[attr]);
    }
    if (key === 'edu.highest') {
      var h = get('edu.highest');
      var map = {
        'Post-graduation': degreeCandidates(get('edu.pg.degree'), 'pg').concat(['Post Graduation', 'Post Graduate', 'Postgraduate', 'Masters', "Master's Degree", 'Master', 'PG']),
        'Graduation': degreeCandidates(get('edu.ug.degree'), 'ug').concat(['Graduation', 'Graduate', "Bachelor's Degree", 'Bachelors', 'Bachelor', 'Under Graduate', 'UG', 'Degree']),
        'Diploma': ['Diploma'],
        'Class 12': ['12th', 'Class XII', 'Class 12', 'Higher Secondary', 'Intermediate', 'HSC']
      };
      return out(map[h] || [h]);
    }
    if (key === 'edu.backlogs' || key === 'edu.backlogHistory' || key === 'edu.gapYears') {
      var nb = parseFloat(get(key) || '0') || 0;
      if (boolish) return out(nb > 0 ? 'Yes' : 'No');
      return out(String(nb), { n: nb, unit: key === 'edu.gapYears' ? 'years' : 'count' });
    }

    // Career
    if (key === 'career.status') {
      var st = get('career.status') || 'Fresher';
      if (boolish) {
        var asksFresher = /fresher/.test(L);
        return out(asksFresher ? (st === 'Fresher' ? 'Yes' : 'No') : (st === 'Experienced' ? 'Yes' : 'No'));
      }
      return out(st === 'Fresher' ? ['Fresher', 'Entry level', 'Student', 'Graduate', '0 years'] : ['Experienced', 'Experienced professional', 'Professional', 'Working professional']);
    }
    if (key === 'career.exp') {
      var yrs = parseFloat(get('career.expYears') || '0') || 0;
      var mos = parseFloat(get('career.expMonths') || '0') || 0;
      var total = yrs + mos / 12;
      var askMonths = /month/.test(L) && !/year/.test(L);
      var askYears = /year|yrs/.test(L) && !/month/.test(L);
      if (opts) {
        if (askMonths && ctx.expHasYearsField) return out([String(Math.round(mos))], { n: Math.round(mos), unit: 'count' });
        if (askYears && ctx.expHasMonthsField) return out([String(Math.floor(yrs))], { n: Math.floor(yrs), unit: 'count' });
        return out(total === 0 ? ['Fresher', '0', '0 years', 'No experience', 'Less than 1 year'] : [], { n: askMonths ? total * 12 : total, unit: askMonths ? 'months' : 'years' });
      }
      if (askMonths) return out(String(ctx.expHasYearsField ? Math.round(mos) : Math.round(total * 12)));
      if (askYears && ctx.expHasMonthsField) return out(String(Math.floor(yrs)));
      if (d.inputType === 'number' && d.step && d.step === '1') return out(String(Math.round(total)));
      return out(String(round(total, 1)));
    }
    if (key === 'career.currentCtc' || key === 'career.expectedCtc') {
      var lk = get(key);
      if (!filled(lk) && key === 'career.currentCtc' && get('career.status') === 'Fresher') lk = '0';
      if (!filled(lk)) return null;
      var lakh = parseFloat(lk) || 0;
      if (opts) return out([], { n: lakh, unit: 'lakhs' });
      var monthly = /month|per month|monthly|p\.?m\.?\b/.test(L);
      var inLakhs = /lakh|lac|lpa|\bl\b|in l\b/.test(L);
      var inRupees = /inr|rupee|₹|\brs\b|per annum|annual|yearly|in numbers|amount/.test(L) && !inLakhs;
      if (monthly) return out(String(Math.round(lakh * 100000 / 12)));
      if (inRupees || (d.inputType === 'number' && d.min && parseFloat(d.min) >= 1000)) return out(String(Math.round(lakh * 100000)));
      if (d.inputType === 'number' || inLakhs) return out(String(lakh));
      return out(lakh === 0 ? '0' : lakh + ' LPA');
    }
    if (key === 'career.noticeDays') {
      var days = parseInt(get('career.noticeDays') || '0', 10) || 0;
      if (opts) return out(days === 0 ? ['Immediate', 'Immediately', 'Immediate joiner', '0 days', 'Serving notice period', 'Less than 15 days'] : [], { n: days, unit: 'days' });
      if (boolish) return out(days === 0 ? 'Yes' : 'No');
      if (/month/.test(L)) return out(String(round(days / 30, 1)));
      if (d.inputType === 'number' || /days|in days/.test(L)) return out(String(days));
      return out(days === 0 ? 'Immediate' : days + ' days');
    }
    if (key === 'career.lastWorkingDay') return out(formatDate(get('career.lastWorkingDay'), d));
    if (key === 'career.earliestJoin') {
      var ej = get('career.earliestJoin');
      if (!filled(ej)) {
        var lwd = get('career.lastWorkingDay');
        ej = filled(lwd) ? lwd : addDays(get('career.noticeDays') || 0);
      }
      if (d.kind === 'text' && !/date|dd|mm/.test(L) && !d.placeholder) {
        var nd = parseInt(get('career.noticeDays') || '0', 10);
        return out(nd === 0 ? 'Immediately' : 'Within ' + nd + ' days');
      }
      return out(formatDate(ej, d));
    }
    if (key === 'career.currentCity') {
      var cc = get('career.currentCity') || get('address.current.city');
      return out(cc);
    }
    if (key === 'career.preferredLocations') {
      var pl = String(get('career.preferredLocations') || '');
      return out(opts ? pl.split(/\s*,\s*/).concat(['Any', 'Anywhere in India', 'Flexible']) : pl);
    }
    if (key === 'career.workMode') { var wm = get('career.workMode') || 'Any'; return out(boolish ? 'Yes' : (WORKMODE[wm] || [wm])); }
    if (key === 'career.relocate' || key.indexOf('other.') === 0 && /workedBefore|relativesHere|bondOk|travelOk|shiftsOk|passport|laptop/.test(key)) {
      var yn = get(key);
      if (!filled(yn)) return null;
      return out(d.kind === 'checkbox' ? String(yesNo(yn) === 'Yes') : yesNo(yn));
    }
    if (key === 'other.referral') {
      var rf = get('other.referral');
      if (boolish) return out(filled(rf) ? 'Yes' : 'No');
      return out(rf);
    }
    if (key === 'other.howHeard') return out([get('other.howHeard'), 'LinkedIn', 'Job portal', 'Naukri', 'Company website', 'Careers page', 'Online', 'Other']);
    if (key === 'skills.list' || key === 'skills.certifications') {
      var arr = get(key) || [];
      if (!arr.length) return null;
      if (opts) return out(arr);
      return out(arr.join(', '));
    }
    if (key === 'personal.languages') {
      var lang = String(get(key) || '');
      return out(opts ? lang.split(/\s*,\s*/) : lang);
    }
    var plain = get(key);
    if (Array.isArray(plain)) plain = plain.join(', ');
    return out(plain);
  }

  // ---------- option matching ----------
  var PLACEHOLDER_OPT = /^(select|choose|pick|please|--|—|none selected|\s*$)/i;
  var YES = /^(yes|y|true|i am|i do|i have|i will|i can|sure|ok|okay|willing|agree)\b/;
  var NO = /^(no|n|false|i am not|i do not|i dont|i have not|i havent|not)\b/;

  function wordIn(hay, needle) {
    if (!needle) return false;
    var esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^| )' + esc + '( |$)').test(hay);
  }

  var DEG_LEVEL = /^(bachelor|master|doctorate|doctoral)s?( degree)?$|^(under ?graduate|post ?graduate|graduate|graduation|post graduation|ug|pg)( degree)?$/;
  var DEG_NAMED = /\b(bachelor|master|doctor)s? (of|in) [a-z]|^(b|m) ?(tech|e|sc|com|a|ca|ba|arch|pharm|des|ed|eng)\b|^(mba|mca|bca|bba|ph ?d)\b/;
  function scoreOption(cand, o) {
    var c = norm(cand), t = norm(o.text), v = norm(o.value);
    if (!c) return 0;
    if (c === t || c === v) return 100;
    // a level word ("Bachelor", "Graduate") never picks one particular degree ("Bachelor of Arts")
    if (DEG_LEVEL.test(c) && DEG_NAMED.test(t)) return 0;
    if (YES.test(c) && YES.test(t) && c.length <= 4) return 95;
    if (NO.test(c) && NO.test(t) && c.length <= 3) return 95;
    if (t.length >= 2 && (t.indexOf(c + ' ') === 0 || (c.length >= 2 && c.indexOf(t + ' ') === 0))) return 80;
    if (c.length >= 3 && wordIn(t, c)) return 70;
    if (t.length >= 3 && wordIn(c, t)) return 60;
    if (c.length >= 4 && t.indexOf(c) !== -1) return 55;
    return 0;
  }

  // Parse an option label into a numeric range in `unit`.
  function parseRange(text, unit) {
    var t = lower(text).replace(/,/g, '').replace(/₹|rs\.?|inr/g, ' ');
    if (unit === 'days' && /immediate|^0\b|serving/.test(t) && !/more|after/.test(t)) return [0, 0];
    if (unit === 'years' && /fresher|no experience|entry|^0$/.test(t)) return [0, 0.99];
    var nums = [];
    var re = /(\d+(?:\.\d+)?)\s*(k|l|lakhs?|lacs?|lpa|cr|crores?|months?|mos?|weeks?|wks?|days?|years?|yrs?)?/g, mm;
    while ((mm = re.exec(t))) nums.push({ n: parseFloat(mm[1]), u: mm[2] || '' });
    if (!nums.length) return null;
    var unitWord = (/month/.test(t) ? 'month' : /week/.test(t) ? 'week' : /year|yr/.test(t) ? 'year' : /day/.test(t) ? 'day' : '');
    function conv(x) {
      var n = x.n, u = x.u || unitWord;
      if (unit === 'days') { if (/^mo/.test(u) || u === 'month') return n * 30; if (/^w/.test(u) || u === 'week') return n * 7; if (/^y/.test(u) || u === 'year') return n * 365; return n; }
      if (unit === 'years') { if (/^mo/.test(u) || u === 'month') return n / 12; return n; }
      if (unit === 'months') { if (/^y/.test(u) || u === 'year') return n * 12; return n; }
      if (unit === 'lakhs') { if (/^k/.test(u)) return n * 1000 / 100000; if (/^cr/.test(u)) return n * 100; if (/^l/.test(u)) return n; return n >= 1000 ? n / 100000 : n; }
      return n;
    }
    var a = conv(nums[0]);
    if (/less than|below|under|upto|up to|within|<|maximum|max\b|or less/.test(t)) return [0, a];
    if (/more than|above|over|greater|>|\+|and above|or more|plus|minimum/.test(t) && nums.length === 1) return [a, Infinity];
    if (nums.length >= 2 && /-|to|–|and/.test(t)) return [a, conv(nums[1])];
    return [a, a];
  }

  function matchNumeric(options, numeric) {
    var parsed = [], count = 0;
    options.forEach(function (o, i) {
      var r = parseRange(o.text || o.value, numeric.unit);
      if (r) count++;
      parsed.push(r ? { i: i, lo: r[0], hi: r[1] } : null);
    });
    var real = options.filter(function (o) { return !PLACEHOLDER_OPT.test(o.text || '') || o.value; }).length;
    if (count < Math.max(2, Math.ceil(real / 2))) return -1;
    var n = numeric.n, best = -1, bestW = Infinity, bestDist = Infinity, nearest = -1;
    parsed.forEach(function (r) {
      if (!r) return;
      if (n >= r.lo && n <= r.hi + 1e-9) {
        var w = r.hi - r.lo;
        if (w < bestW) { bestW = w; best = r.i; }
      }
      var dist = n < r.lo ? r.lo - n : n > r.hi ? n - r.hi : 0;
      if (dist < bestDist) { bestDist = dist; nearest = r.i; }
    });
    if (best !== -1) return best;
    // Half-open ranges like "1-2 years" vs "2-3 years" leave gaps for 1.5 etc. — nearest is fine.
    return nearest;
  }

  // Returns index into options or -1.
  function matchOption(options, values, numeric) {
    if (!options || !options.length) return -1;
    var bestIdx = -1, bestScore = 0;
    for (var c = 0; c < (values || []).length; c++) {
      for (var i = 0; i < options.length; i++) {
        var o = options[i];
        if (PLACEHOLDER_OPT.test(o.text || '') && !o.value) continue;
        var s = scoreOption(values[c], o) - c * 2; // earlier candidates win ties
        if (s > bestScore) { bestScore = s; bestIdx = i; }
      }
      if (bestScore >= 78) return bestIdx;
    }
    if (numeric && isFinite(numeric.n)) {
      var ni = matchNumeric(options, numeric);
      if (ni !== -1) return ni;
    }
    return bestScore >= 55 ? bestIdx : -1;
  }

  // ---------- saved answers ----------
  var STOP = { a: 1, an: 1, the: 1, you: 1, your: 1, are: 1, is: 1, do: 1, does: 1, to: 1, of: 1, in: 1, for: 1, and: 1, or: 1, with: 1, on: 1, at: 1, be: 1, this: 1, that: 1, have: 1, has: 1, we: 1, us: 1, our: 1, please: 1, will: 1, can: 1, if: 1, any: 1, what: 1, how: 1, i: 1, me: 1, my: 1, it: 1 };
  function tokens(s) { return norm(s).replace(/[?%+₹]/g, ' ').split(' ').filter(function (w) { return w && !STOP[w]; }); }
  function matchAnswer(question, answers) {
    if (!question || !answers || !answers.length) return null;
    var qt = tokens(question), qn = norm(question).replace(/\?/g, '').trim();
    if (!qt.length) return null;
    var best = null, bestScore = 0;
    answers.forEach(function (a) {
      if (!a || !filled(a.q) || !filled(a.a)) return;
      if (norm(a.q).replace(/\?/g, '').trim() === qn) { if (bestScore < 2) { best = a; bestScore = 2; } return; }
      var at = tokens(a.q);
      var set = {}, inter = 0;
      at.forEach(function (w) { set[w] = 1; });
      var uni = Object.assign({}, set);
      qt.forEach(function (w) { if (set[w]) inter++; uni[w] = 1; });
      var j = inter / Object.keys(uni).length;
      if (inter >= 2 && j >= 0.6 && j > bestScore) { best = a; bestScore = j; }
    });
    return best;
  }

  RF.matcher = {
    norm: norm, classify: classify, resolve: resolve, matchOption: matchOption, parseRange: parseRange,
    matchAnswer: matchAnswer, isSensitive: isSensitive, looksLikeQuestion: looksLikeQuestion,
    detectLevel: detectLevel, formatDate: formatDate, hasYesNoOptions: hasYesNoOptions, RULES: RULES,
    datePartValues: datePartValues, parseAnyDate: parseAnyDate, experienceEntries: experienceEntries, filledLevels: filledLevels
  };
})(globalThis);
