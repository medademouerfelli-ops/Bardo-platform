'use strict';
// Matching engine: CV <-> opportunity. Pure functions, no I/O, no AI API.
// Skills are matched through a bilingual (EN/FR) taxonomy so "comptabilité" and "accounting" count as the same skill.

const RAW = {
  'Python': 'python|django|flask|pandas|numpy',
  'JavaScript': 'javascript|js|typescript|nodejs|node|react|reactjs|vue|vuejs|angular|nextjs|jquery',
  'Web development': 'web development|web developer|developpement web|frontend|front end|backend|back end|full stack|fullstack|html|css|wordpress|php|laravel|symfony',
  'Java': 'java|spring boot|springboot|j2ee',
  'C / C++': 'cpp|c language|langage c|arduino',
  'C# / .NET': 'csharp|dotnet|asp net',
  'Mobile development': 'mobile development|developpement mobile|android|ios|flutter|react native|kotlin|swiftui',
  'SQL & databases': 'sql|mysql|postgresql|postgres|oracle|mongodb|database|databases|bases de donnees|nosql',
  'Data analysis': 'data analysis|data analyst|analyse de donnees|power bi|powerbi|tableau|business intelligence|statistics|statistiques|data visualization',
  'Machine learning / AI': 'machine learning|deep learning|artificial intelligence|intelligence artificielle|nlp|computer vision|tensorflow|pytorch|llm|data science',
  'Cybersecurity': 'cybersecurity|cyber security|cybersecurite|pentest|securite informatique|ethical hacking|information security',
  'DevOps & cloud': 'devops|docker|kubernetes|aws|azure|gcp|cloud|ci cd|linux',
  'Networking & IT support': 'networking|reseaux informatiques|cisco|it support|helpdesk|help desk|system administration|administration systeme',
  'UI/UX design': 'ui ux|ux|ui design|figma|user experience|wireframe|prototyping|adobe xd',
  'Graphic design': 'graphic design|graphisme|photoshop|illustrator|canva|branding|design graphique|indesign',
  'Video & photo': 'video editing|montage video|premiere pro|after effects|photography|photographie|videography|capcut',
  'Digital marketing': 'digital marketing|marketing digital|seo|sem|google ads|facebook ads|meta ads|email marketing|growth hacking|ppc|community management|community manager',
  'Social media': 'social media|reseaux sociaux|instagram|tiktok|linkedin|content creation|creation de contenu',
  'Marketing': 'marketing|brand management|market research|etude de marche|advertising|publicite',
  'Content writing': 'content writing|copywriting|redaction|blogging|journalism|journalisme|storytelling',
  'Sales': 'sales|vente|business development|prospecting|prospection|crm|salesforce|negotiation|negociation|b2b|commercial',
  'Customer service': 'customer service|service client|customer support|relation client|call center',
  'Finance': 'finance|financial analysis|analyse financiere|investment|banking|banque|audit|controlling|controle de gestion',
  'Accounting': 'accounting|comptabilite|bookkeeping|sage|quickbooks|fiscalite|taxation',
  'Project management': 'project management|gestion de projet|agile|scrum|kanban|jira|pmp|product management|product owner',
  'HR & recruitment': 'human resources|ressources humaines|hr|rh|recruitment|recrutement|talent management|talent acquisition|onboarding',
  'Operations & logistics': 'operations|logistics|logistique|supply chain|procurement|achats|inventory|warehouse',
  'Consulting & strategy': 'consulting|conseil|strategy|strategie|business analysis|business plan|business model',
  'Entrepreneurship': 'entrepreneurship|entrepreneuriat|startup|start up|innovation|lean startup|pitching|incubator|incubateur',
  'Excel & Office': 'excel|powerpoint|microsoft office|ms word|google sheets|office 365|vba',
  'Teaching': 'teaching|enseignement|teacher|enseignant|tutoring|soutien scolaire|tutor|lesson plans|pedagogy|pedagogie|classroom|curriculum',
  'English teaching': 'english teaching|teaching english|tefl|tesol|celta|ielts|toefl|esl|english tutor',
  'French teaching': 'french teaching|teaching french|fle|francais langue etrangere',
  'Children & youth': 'children|enfants|kids|youth|jeunesse|childcare|summer camp|colonie de vacances|scouts|animation|animateur|babysitting|kindergarten|primary school',
  'Public speaking': 'public speaking|prise de parole|debate|debating|toastmasters',
  'Volunteering & NGO': 'volunteering|volunteer|benevolat|ngo|ong|nonprofit|non profit|association|charity|humanitarian|humanitaire|red crescent|croissant rouge',
  'Events & community': 'event management|event organization|organisation evenements|organisation d evenements|events|community building|conference|workshop',
  'Fundraising & partnerships': 'fundraising|collecte de fonds|sponsoring|sponsorship|partnerships|partenariats|grant writing',
  'Leadership & teamwork': 'leadership|team leader|team management|chef d equipe|teamwork|travail d equipe|president|vice president|vp|coordinator|coordinateur',
  'SDG & sustainability': 'sdg|sdgs|sustainability|durabilite|climate|climat|environment|environnement|recycling|recyclage',
  'Renewable energy': 'renewable energy|energie renouvelable|solar|photovoltaic|photovoltaique|solaire|wind energy|eolien|clean energy|energy efficiency|efficacite energetique',
  'Research & science': 'research|recherche|laboratory|laboratoire|biology|biologie|chemistry|chimie|physics|physique|biotech|biotechnology',
  'Health & medicine': 'health|sante|medical|medecine|nursing|infirmier|pharmacy|pharmacie|public health|first aid|premiers secours',
  'Mechanical engineering': 'mechanical|mecanique|solidworks|catia|autocad|cad|cao|manufacturing|fabrication|industrial engineering|genie industriel|maintenance',
  'Electrical & electronics': 'electrical|electrique|electronics|electronique|embedded|systemes embarques|plc|automation|automatisme|robotics|robotique|iot',
  'Civil engineering & architecture': 'civil engineering|genie civil|architecture|construction|bim|revit|urbanism|urbanisme|topography',
  'Law': 'law|droit|legal|juridique|contracts|contrats|compliance|paralegal',
  'Tourism & hospitality': 'tourism|tourisme|hospitality|hotellerie|hotel|restaurant|tour guide',
  'Arts & culture': 'music|musique|theatre|theater|dance|danse|painting|drawing|dessin|museum|arts',
  'English': 'english|anglais',
  'French': 'french|francais|francophone',
  'Arabic': 'arabic|arabe',
  'German': 'german|allemand|deutsch',
  'Spanish': 'spanish|espagnol',
  'Italian': 'italian|italien',
  'Turkish': 'turkish|turc',
  'Portuguese': 'portuguese|portugais',
  'Chinese': 'chinese|chinois|mandarin',
};

const STOP = new Set(('the and for with from that this have has are was were you your our their about into over under work working worked experience experiences skills skill ' +
  'cv resume curriculum vitae email phone address name date year years month months les des une dans pour avec sur par est sont aux que qui mon ma mes notre nos ' +
  'education formation projet projets stage stages competences langues langue profil objectif contact universite university ecole school licence master ' +
  'present current responsible responsable team equipe tasks taches mission missions').split(/\s+/));

function norm(s) {
  return ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/c\+\+/g, 'cpp').replace(/c#/g, 'csharp').replace(/\.net\b/g, 'dotnet').replace(/node\.js/g, 'nodejs').replace(/\bui\/ux\b/g, 'ui ux').replace(/\bci\/cd\b/g, 'ci cd')
    .replace(/[^a-z0-9]+/g, ' ') + ' ';
}
const INDEX = Object.entries(RAW).map(([name, syn]) => ({ name, syn: syn.split('|').map(x => ' ' + norm(x).trim() + ' ') }));

// Returns canonical skills found in text, with a count (more mentions = stronger evidence).
function extractSkills(text) {
  const n = norm(text), out = {};
  for (const { name, syn } of INDEX) {
    let c = 0;
    for (const s of syn) { let i = -1; while ((i = n.indexOf(s, i + 1)) !== -1) { c++; i += s.length - 2; } }
    if (c) out[name] = c;
  }
  return out;
}

// ---------- regions ----------
const R = {
  Europe: 'albania,andorra,austria,belarus,belgium,bosnia and herzegovina,bulgaria,croatia,cyprus,czech republic,czechia,denmark,estonia,finland,france,germany,greece,hungary,iceland,ireland,italy,kosovo,latvia,lithuania,luxembourg,malta,moldova,montenegro,netherlands,north macedonia,norway,poland,portugal,romania,serbia,slovakia,slovenia,spain,sweden,switzerland,ukraine,united kingdom,uk,turkey,turkiye',
  Asia: 'india,china,japan,south korea,korea,indonesia,vietnam,thailand,malaysia,philippines,singapore,sri lanka,pakistan,bangladesh,nepal,cambodia,taiwan,hong kong,kazakhstan,uzbekistan,mongolia,jordan,lebanon,uae,united arab emirates,saudi arabia,qatar,oman,kuwait,bahrain,iraq,georgia,armenia,azerbaijan',
  'South America': 'brazil,argentina,chile,colombia,peru,ecuador,bolivia,paraguay,uruguay,venezuela',
  Egypt: 'egypt',
};
const REGION_OF = {};
for (const [r, list] of Object.entries(R)) list.split(',').forEach(c => REGION_OF[norm(c).trim()] = r);
const regionOf = country => REGION_OF[norm(country).trim()] || 'Other';
const COUNTRIES = [...new Set(Object.values(R).join(',').split(',').concat(['morocco', 'algeria', 'tunisia', 'kenya', 'ghana', 'nigeria', 'senegal', 'south africa', 'mexico', 'canada', 'united states', 'australia']))]
  .map(c => c.replace(/\b\w/g, m => m.toUpperCase())).filter(c => !['Uk', 'Uae', 'Turkiye', 'Czechia', 'Korea'].includes(c)).sort();

// ---------- text similarity (TF-IDF cosine) ----------
const tokens = t => norm(t).trim().split(' ').filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
function tfidfIndex(docs) {
  const df = {}; docs.forEach(d => new Set(tokens(d)).forEach(w => df[w] = (df[w] || 0) + 1));
  return { df, N: Math.max(1, docs.length) };
}
function vec(text, ix) {
  const tf = {}; tokens(text).forEach(w => tf[w] = (tf[w] || 0) + 1);
  const v = {}; let n = 0;
  for (const w in tf) { const x = (1 + Math.log(tf[w])) * Math.log(1 + ix.N / (1 + (ix.df[w] || 0))); v[w] = x; n += x * x; }
  return { v, n: Math.sqrt(n) };
}
function cosine(a, b) { if (!a.n || !b.n) return 0; let d = 0; for (const w in a.v) if (b.v[w]) d += a.v[w] * b.v[w]; return d / (a.n * b.n); }

// ---------- opportunity requirements ----------
function requirements(opp) {
  const listed = String(opp.skills || '').split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
  const req = new Set(), custom = [];
  for (const item of listed) {
    const found = Object.keys(extractSkills(item));
    if (found.length) found.forEach(f => req.add(f)); else custom.push(norm(item).trim());
  }
  Object.keys(extractSkills(opp.title)).forEach(f => req.add(f));
  let inferred = false;
  if (!req.size && !custom.length) { // nothing listed: infer a few from the description, flagged as weaker evidence
    Object.entries(extractSkills(opp.description)).sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([k]) => req.add(k)); inferred = req.size > 0;
  }
  return { skills: [...req], custom: custom.filter(Boolean), inferred };
}


// ---------- what the opportunity page says beyond skills: backgrounds, languages, logistics ----------
const BG = {
  'Business & Management': 'business|management|gestion|commerce|finance|accounting|comptabilite|economics|economie|entrepreneurship|administration',
  'Marketing & Communication': 'marketing|communication|public relations|journalism|journalisme|advertising|branding',
  'IT & Computer Science': 'computer science|informatique|software|information technology|data science|computer engineering|cybersecurity|web development|information systems',
  'Engineering': 'engineering|engineer|ingenieur|mechanical|electrical|civil engineering|telecommunications|genie',
  'Education & Languages': 'education|pedagogy|teaching|linguistics|languages|letters|literature|english studies|tefl|tesol|langues',
  'Design & Arts': 'graphic design|design|architecture|fine arts|photography|film|video production|multimedia',
  'Social Sciences & Law': 'law|droit|political science|psychology|sociology|international relations|social work|anthropology|human sciences',
  'Health & Life Sciences': 'medicine|medical|health|nursing|pharmacy|biology|biotechnology|chemistry|public health|agronomy',
  'Sciences & Maths': 'mathematics|maths|physics|statistics',
};
const BG_INDEX = Object.entries(BG).map(([name, syn]) => ({ name, syn: syn.split('|').map(x => ' ' + norm(x).trim() + ' ') }));
function backgroundsIn(text) { const n = norm(text); return BG_INDEX.filter(b => b.syn.some(s => n.includes(s))).map(b => b.name); }
const BACKGROUNDS = Object.keys(BG);
const LANG_LIST = ['English', 'French', 'Arabic', 'German', 'Spanish', 'Italian', 'Turkish', 'Portuguese', 'Chinese'];
const LOGISTICS = {   // flag -> [yes pattern, no pattern]
  accommodation: [/(accommodation|housing|lodging)\s*(is\s*|will be\s*)?(provided|included|covered|free|offered|arranged)|(free|provided|included|shared)\s*(accommodation|housing|lodging)|(we|host|company)\s*(provide|offer|arrange)s?\s*(accommodation|housing)|hebergement\s*(fourni|inclus|gratuit)/i, /no\s*(accommodation|housing)|(accommodation|housing)\s*(is\s*)?(not\s*(provided|included|covered)|at your own)|without\s*(accommodation|housing)|not\s*include\s*accommodation/i],
  meals: [/(meals?|lunch|breakfast|dinner|food)\s*(is\s*|are\s*|will be\s*)?(provided|included|covered|free|offered)|(free|provided|included)\s*(meals?|lunch|breakfast|dinner)|repas\s*(fournis?|inclus)/i, /no\s*meals?|meals?\s*(are\s*)?not\s*(provided|included)/i],
  pickup: [/airport\s*pick[- ]?up|pick(ed)?[- ]?up\s*(at|from)\s*(the\s*)?airport|(transport(ation)?|transfer)\s*(from|to)\s*(the\s*)?airport|(local\s*)?transport(ation)?\s*(is\s*)?(provided|covered|included)/i, /no\s*(airport\s*)?(pick[- ]?up|transport)/i],
  stipend: [/(stipend|allowance|salary|monthly\s*pay|remuneration|paid\s*(internship|position|role|job|work)|compensation|per\s*month)\b[^\n]{0,60}?(\d|provided|offered|included)|\bpaid\b(?!\s*for\s*by)|(receive|get)\s*(a\s*)?(stipend|salary|allowance)|(indemnite|remuneration)/i, /unpaid|no\s*(stipend|salary|allowance|pay|remuneration)|not\s*paid|volunteer\s*basis\s*only/i],
  visa: [/visa\s*(support|assistance|help|letter|invitation|sponsorship|is\s*(provided|covered|arranged))|(support|help|assist)\w*\s*(with|for)\s*(the\s*)?(visa|work\s*permit)|work\s*permit\s*(is\s*)?(provided|arranged|covered)|invitation\s*letter/i, /no\s*visa\s*(support|assistance)|visa\s*(is\s*)?(your|the\s*applicant'?s?)\s*responsibility/i],
  insurance: [/(health\s*)?insurance\s*(is\s*)?(provided|included|covered)|(provided|included)\s*(health\s*)?insurance|medical\s*insurance/i, /no\s*insurance|insurance\s*(is\s*)?not\s*(provided|included)/i],
  certificate: [/certificate|reference\s*letter|letter\s*of\s*recommendation|attestation/i, null],
  remote: [/\b(remote|virtual|online|work\s*from\s*home)\s*(internship|volunteer|project|work|position|opportunity|role|exchange)|virtual\s*exchange/i, /on[- ]?site\s*only|not\s*remote|physical\s*presence/i],
};
const LOGISTIC_LABELS = { accommodation: 'Accommodation', meals: 'Meals', pickup: 'Airport pickup or transport', stipend: 'Paid or stipend', visa: 'Visa support', insurance: 'Insurance', certificate: 'Certificate', remote: 'Remote or virtual' };
// Returns { backgrounds[], languages[], logistics:{flag: true|false|null}, hours_per_week, stipend_note }. null means the text says nothing about it.
function extractDetails(text, extra = {}) {
  const t = String(text || ''), logistics = {};
  for (const [k, [yes, no]] of Object.entries(LOGISTICS)) logistics[k] = no && no.test(t) ? false : yes.test(t) ? true : null;
  const langs = Object.keys(extractSkills(t)).filter(x => LANGS.has(x));
  const hrs = t.match(/(\d{1,2})(?:\s*[-–to]+\s*(\d{1,2}))?\s*(?:working\s*)?hours?\s*(?:per|a|\/|each)\s*week/i), money = t.match(/(?:€|\$|£|usd|eur|tnd)\s?\d[\d.,]*(?:\s*(?:per|\/|a)\s*(?:month|week|day))?|\d[\d.,]*\s*(?:€|\$|£|usd|eur|tnd)(?:\s*(?:per|\/|a)\s*(?:month|week|day))?/i);
  const given = a => (Array.isArray(a) ? a : String(a || '').split(/[,;\n]/)).map(x => String(x).trim()).filter(Boolean);
  const bgs = [...new Set([...given(extra.backgrounds).flatMap(b => { const f = backgroundsIn(b); return f.length ? f : [b.slice(0, 60)]; }), ...backgroundsIn(t)])];
  return { backgrounds: bgs.slice(0, 8), languages: [...new Set([...given(extra.languages).filter(l => LANG_LIST.includes(l)), ...langs])], logistics,
    hours_per_week: hrs ? Number(hrs[2] || hrs[1]) : null, stipend_note: money ? money[0].trim().slice(0, 40) : '' };
}
// Cleans details coming from the screen or the API; keeps only known keys.
function cleanDetails(d) {
  d = d && typeof d === 'object' ? d : {}; const lg = {};
  for (const k of Object.keys(LOGISTICS)) lg[k] = d.logistics && (d.logistics[k] === true || d.logistics[k] === false) ? d.logistics[k] : null;
  const list = a => (Array.isArray(a) ? a : String(a || '').split(/[,;\n]/)).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 8);
  const h = Number(d.hours_per_week);
  return { backgrounds: list(d.backgrounds), languages: list(d.languages).filter(l => LANG_LIST.includes(l)), logistics: lg, hours_per_week: h > 0 && h <= 80 ? h : null, stipend_note: String(d.stipend_note || '').slice(0, 40) };
}

// Filters picked on screen. A "must" flag keeps only opportunities that say yes; a flag the page never mentions is kept unless unknown === 'drop'.
//   { products[], regions[], countries[], months_min, months_max, start_from, start_to, languages[], backgrounds[], must:[flag], unknown:'keep'|'drop', open_slots, deadline_days, query }
function passes(opp, f, today = Date.now()) {
  if (!f) return true;
  const det = opp.details || extractDetails(`${opp.description || ''} ${opp.skills || ''}`), drop = f.unknown === 'drop';
  if (f.products && f.products.length && !f.products.includes(opp.product)) return false;
  const reg = opp.region || regionOf(opp.country);
  if (f.regions && f.regions.length && !f.regions.includes(reg)) return false;
  if (f.countries && f.countries.length && !f.countries.some(c => norm(c) === norm(opp.country))) return false;
  const m = Number(opp.duration_months);
  if (f.months_min && m < Number(f.months_min)) return false;
  if (f.months_max && m > Number(f.months_max)) return false;
  const st = Date.parse(opp.start_date);
  if (f.start_from && !isNaN(st) && st < Date.parse(f.start_from)) return false;
  if (f.start_to && !isNaN(st) && st > Date.parse(f.start_to)) return false;
  if (f.deadline_days && opp.deadline) { const left = (Date.parse(opp.deadline) - today) / DAY; if (left > Number(f.deadline_days)) return false; }
  if (f.open_slots && opp.slots_left !== undefined && opp.slots_left <= 0) return false;
  for (const k of f.must || []) { const v = det.logistics[k]; if (v === false || (v === null && drop)) return false; }
  if (f.languages && f.languages.length) { const have = det.languages; if (have.length ? !f.languages.some(l => have.includes(l)) : drop) return false; }
  if (f.backgrounds && f.backgrounds.length) { const have = det.backgrounds; if (have.length ? !f.backgrounds.some(b => have.includes(b)) : drop) return false; }
  if (f.query && !norm(`${opp.title} ${opp.country} ${opp.city || ''} ${opp.skills || ''} ${opp.description || ''}`).includes(' ' + norm(f.query).trim())) return false;
  return true;
}

// ---------- scoring ----------
const W = { skills: 40, text: 10, destination: 20, duration: 10, timing: 15, motivation: 5 };
const DUR = { '1–3 months': [1, 3], '3–6 months': [3, 6], '6–12 months': [6, 12] };
const DAY = 864e5;
const pct = (x, w) => Math.round(x * w * 10) / 10;

// ep: {text, field, product, regions[], duration, start_date, motivation}   opp: {title, product, country, duration_months, start_date, skills, description, deadline, status}
const LANGS = new Set(['English', 'French', 'Arabic', 'German', 'Spanish', 'Italian', 'Turkish', 'Portuguese', 'Chinese']);
function score(ep, opp, ctx = {}) {
  const reasons = [], today = ctx.today || Date.now();
  const epSkills = ctx.epSkills || extractSkills((ep.text || '') + ' ' + (ep.field || ''));
  const req = ctx.req || requirements(opp);
  const hasCv = !!(ep.text && ep.text.trim().length > 80);
  let total = 0;

  // skills
  const need = req.skills.length + req.custom.length;
  const epNorm = norm((ep.text || '') + ' ' + (ep.field || ''));
  const matched = req.skills.filter(s => epSkills[s]);
  const customHit = req.custom.filter(c => epNorm.includes(' ' + c + ' '));
  const missing = req.skills.filter(s => !epSkills[s]).concat(req.custom.filter(c => !customHit.includes(c)));
  let sk;
  if (!need) { sk = 0.5; reasons.push({ k: 'skills', ok: null, pts: pct(sk, W.skills), max: W.skills, text: 'The opportunity lists no required skills' }); }
  else {
    // spoken languages count half: sharing a language says less than sharing a core skill
    const wt = x => LANGS.has(x) ? 0.5 : 1, sum = a => a.reduce((t, x) => t + wt(x), 0);
    sk = (sum(matched) + customHit.length) / (sum(req.skills) + req.custom.length); if (req.inferred) sk = Math.min(sk, 0.8);
    reasons.push({ k: 'skills', ok: sk >= 0.5, pts: pct(sk, W.skills), max: W.skills, text: `${matched.length + customHit.length} of ${need} required skills found${hasCv ? '' : ' (no CV, based on field of study only)'}` });
  }
  total += pct(sk, W.skills);

  // text similarity
  let tx = 0;
  if (ctx.ix) { tx = Math.min(1, cosine(vec((ep.text || '') + ' ' + (ep.field || ''), ctx.ix), vec(`${opp.title} ${opp.skills || ''} ${opp.description || ''}`, ctx.ix)) * 2.2); }
  reasons.push({ k: 'text', ok: tx >= 0.4, pts: pct(tx, W.text), max: W.text, text: tx >= 0.4 ? 'CV wording is close to the job description' : 'Little overlap between CV and job description wording' });
  total += pct(tx, W.text);

  // destination
  const reg = opp.region || regionOf(opp.country), pref = (ep.regions || []).filter(Boolean);
  let ds;
  if (!pref.length) { ds = 0.5; reasons.push({ k: 'destination', ok: null, pts: pct(ds, W.destination), max: W.destination, text: 'No destination preference given' }); }
  else if (pref.includes('Anywhere') || pref.includes(reg)) { ds = 1; reasons.push({ k: 'destination', ok: true, pts: W.destination, max: W.destination, text: `${opp.country} (${reg}) is in the preferred destinations` }); }
  else { ds = 0; reasons.push({ k: 'destination', ok: false, pts: 0, max: W.destination, text: `Wants ${pref.join(', ')}, but this is in ${reg}` }); }
  total += pct(ds, W.destination);

  // duration
  const m = Number(opp.duration_months), range = DUR[ep.duration];
  let du;
  if (!ep.duration || ep.duration === 'Flexible' || !m) { du = ep.duration === 'Flexible' ? 1 : 0.5; reasons.push({ k: 'duration', ok: du === 1 ? true : null, pts: pct(du, W.duration), max: W.duration, text: du === 1 ? 'Flexible on duration' : 'Duration not specified' }); }
  else if (m >= range[0] - 0.01 && m <= range[1] + 0.01) { du = 1; reasons.push({ k: 'duration', ok: true, pts: W.duration, max: W.duration, text: `${m} months fits ${ep.duration}` }); }
  else if (m >= range[0] - 1.5 && m <= range[1] + 1.5) { du = 0.5; reasons.push({ k: 'duration', ok: null, pts: pct(du, W.duration), max: W.duration, text: `${m} months is close to ${ep.duration}` }); }
  else { du = 0; reasons.push({ k: 'duration', ok: false, pts: 0, max: W.duration, text: `${m} months is far from ${ep.duration}` }); }
  total += pct(du, W.duration);

  // timing
  const es = Date.parse(ep.start_date), os = Date.parse(opp.start_date);
  let ti;
  if (isNaN(es) || isNaN(os)) { ti = 0.5; reasons.push({ k: 'timing', ok: null, pts: pct(ti, W.timing), max: W.timing, text: 'Start date unknown' }); }
  else {
    const d = (os - es) / DAY;
    if (d >= -14 && d <= 150) { ti = 1; reasons.push({ k: 'timing', ok: true, pts: W.timing, max: W.timing, text: 'Starts when the applicant is available' }); }
    else if (d > 150 && d <= 300) { ti = 0.5; reasons.push({ k: 'timing', ok: null, pts: pct(ti, W.timing), max: W.timing, text: 'Starts several months after availability' }); }
    else if (d < -14) { ti = 0; reasons.push({ k: 'timing', ok: false, pts: 0, max: W.timing, text: 'Starts before the applicant is available' }); }
    else { ti = 0.2; reasons.push({ k: 'timing', ok: false, pts: pct(ti, W.timing), max: W.timing, text: 'Starts much later than availability' }); }
  }
  total += pct(ti, W.timing);

  // motivation
  const mo = ep.motivation || '';
  let mv = 0.5, mt = 'No motivation signal';
  if (/language/i.test(mo)) { const lang = ['English', 'French', 'Spanish', 'German', 'Italian', 'Turkish', 'Portuguese', 'Chinese', 'Arabic'].some(l => req.skills.includes(l) || /english teaching|french teaching/i.test(opp.title)) || opp.product === 'GTa'; mv = lang ? 1 : 0.3; mt = lang ? 'Wants to improve languages, and this role uses them' : 'Wants to improve languages, but this role barely uses them'; }
  else if (/professional|work experience|network/i.test(mo)) { mv = opp.product === 'GTe' ? 1 : 0.5; mt = opp.product === 'GTe' ? 'Wants professional experience, and this is a professional internship' : 'Wants professional experience'; }
  else if (/cultures|personal/i.test(mo)) { mv = opp.product === 'GV' ? 1 : 0.6; mt = 'Cultural and personal growth motivation'; }
  reasons.push({ k: 'motivation', ok: mv >= 0.6 ? true : mv < 0.4 ? false : null, pts: pct(mv, W.motivation), max: W.motivation, text: mt });
  total += pct(mv, W.motivation);

  // background: what the opportunity says it wants to study versus what the applicant's field and CV look like
  const wantBg = opp.details && opp.details.backgrounds || [];
  if (wantBg.length) {
    const have = ctx.epBg || backgroundsIn((ep.field || '') + ' ' + (ep.field || '') + ' ' + (ep.text || '').slice(0, 1500)), hit = wantBg.filter(b => have.includes(b) || norm(ep.field).includes(' ' + norm(b).trim() + ' '));
    if (hit.length) { total = Math.min(100, total + 6); reasons.push({ k: 'background', ok: true, pts: 6, max: 0, text: `Background fits: ${hit.join(', ')}` }); }
    else if (have.length) { total *= 0.92; reasons.push({ k: 'background', ok: false, pts: 0, max: 0, text: `Wants ${wantBg.slice(0, 3).join(' or ')}, the profile looks like ${have.slice(0, 2).join(' / ')}` }); }
    else reasons.push({ k: 'background', ok: null, pts: 0, max: 0, text: `Wants ${wantBg.slice(0, 3).join(' or ')}; the applicant's background is not clear` });
  }
  let s = total, productNote = null;
  if (ep.product && opp.product && ep.product !== opp.product) { s *= 0.6; productNote = `Different product: applicant chose ${ep.product}, this is ${opp.product}`; reasons.unshift({ k: 'product', ok: false, pts: 0, max: 0, text: productNote }); }
  s = Math.round(Math.max(0, Math.min(100, s)));
  return { score: s, tier: s >= 70 ? 'strong' : s >= 50 ? 'possible' : 'weak', reasons, matched: matched.concat(customHit), missing, hasCv, inferred: req.inferred };
}

function isOpen(opp, today = Date.now()) {
  if (opp.status && opp.status !== 'open') return false;
  if (opp.slots !== undefined && opp.slots !== null && Number(opp.slots) <= 0) return false;
  if (opp.deadline) { const d = Date.parse(opp.deadline); if (!isNaN(d) && d + DAY < today) return false; }
  return true;
}

// One opportunity -> ranked applicants
function rankEps(opp, eps, opts = {}) {
  const ix = tfidfIndex(eps.map(e => (e.text || '') + ' ' + (e.field || '')).concat([`${opp.title} ${opp.skills || ''} ${opp.description || ''}`]));
  const req = requirements(opp), out = [];
  for (const e of eps) {
    if (!opts.anyProduct && e.product && opp.product && e.product !== opp.product) continue;
    out.push({ ep: e, ...score(e, opp, { ix, req, epBg: undefined }) });
  }
  return out.sort((a, b) => b.score - a.score || (b.hasCv - a.hasCv));
}
// One CV / profile -> ranked opportunities
function rankOpps(ep, opps, opts = {}) {
  const ix = tfidfIndex(opps.map(o => `${o.title} ${o.skills || ''} ${o.description || ''}`).concat([(ep.text || '') + ' ' + (ep.field || '')]));
  const epSkills = extractSkills((ep.text || '') + ' ' + (ep.field || '')), epBg = backgroundsIn((ep.field || '') + ' ' + (ep.field || '') + ' ' + (ep.text || '').slice(0, 1500)), out = [];
  for (const o of opps) {
    if (!opts.includeClosed && !isOpen(o, opts.today)) continue;
    if (!opts.anyProduct && ep.product && o.product && ep.product !== o.product) continue;
    if (opts.filters && !passes(o, opts.filters, opts.today)) continue;
    out.push({ opp: o, ...score(ep, o, { ix, epSkills, epBg }) });
  }
  return out.sort((a, b) => b.score - a.score);
}

module.exports = { extractDetails, cleanDetails, passes, backgroundsIn, BACKGROUNDS, LANG_LIST, LOGISTIC_LABELS, extractSkills, regionOf, COUNTRIES, score, rankEps, rankOpps, isOpen, requirements, norm, SKILL_NAMES: Object.keys(RAW) };
