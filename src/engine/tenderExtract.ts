// Tender document -> structured TenderDoc: key dates, money, eligibility criteria,
// commercial clauses and the document checklist. Rule-based; AI fills gaps (src/ai/tasks.ts).

import type { Criterion, CriterionType, RawDoc, TenderDoc } from './types';
import { parseDate, parseNumber, uid } from './util';

const WORDNUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (w: string) => WORDNUM[w.toLowerCase()] ?? parseInt(w, 10);

/** First money amount in a string: "Rs 18.50 Crore", "₹ 37,00,000", "INR 2.5 lakh". */
export function money(s: string): number | undefined {
  const m = s.match(/(?:rs\.?|inr|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(crores?|cr\b|lakhs?|lacs?)?/i);
  if (!m) return undefined;
  const n = parseFloat(m[1].replace(/,/g, ''));
  const u = (m[2] || '').toLowerCase();
  const mult = u.startsWith('cr') ? 1e7 : u.startsWith('la') ? 1e5 : 1;
  return Number.isFinite(n) ? n * mult : undefined;
}

/** Money explicitly marked with a currency or unit, to avoid picking up percentages or years. */
function markedMoney(s: string): number | undefined {
  const m = s.match(/(?:rs\.?|inr|₹)\s*\d[\d,]*(?:\.\d+)?\s*(?:crores?|cr\b|lakhs?|lacs?)?|\d[\d,]*(?:\.\d+)?\s*(?:crores?|lakhs?|lacs?)\b/i);
  return m ? money(m[0]) : undefined;
}

type Section = 'elig' | 'comm' | 'docs' | 'other' | 'none';

function headingKind(line: string): Section | null {
  const t = line.trim();
  if (t.length > 70 || /[.;]$/.test(t)) return null;
  const isHeading = /^(\d+\.\s+[A-Za-z]|section\s+\d+|[A-Z][A-Z0-9 &/()-]{5,}$)/i.test(t) && (/^(\d+\.\s|section)/i.test(t) || t === t.toUpperCase());
  if (!isHeading) return null;
  const l = t.toLowerCase();
  if (/eligib|qualif/.test(l)) return 'elig';
  if (/document/.test(l)) return 'docs';
  if (/commercial|terms|conditions|payment|contract/.test(l)) return 'comm';
  return 'other';
}

export function extractTender(raw: RawDoc): TenderDoc {
  const lines = raw.text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  // join wrapped lines into logical lines, then tag each with its section
  const logical: { text: string; section: Section }[] = [];
  let section: Section = 'none';
  for (const l of lines) {
    const h = headingKind(l);
    if (h) { section = h; continue; }
    const prev = logical[logical.length - 1];
    if (prev && prev.section === section && !/[.:;]$/.test(prev.text) && /^[a-z(]/.test(l)) prev.text += ' ' + l;
    else logical.push({ text: l.replace(/^[-•*•]\s*/, ''), section });
  }
  const anyElig = logical.some((x) => x.section === 'elig');
  const sentences = logical.flatMap((x) => x.text.split(/(?<=[.;])\s+(?=[A-Z0-9(])/).map((t) => ({ text: t.trim(), section: x.section })));
  const find = (re: RegExp, filter = (s: string) => true) => logical.find((x) => re.test(x.text.toLowerCase()) && filter(x.text))?.text;

  const doc: TenderDoc = { id: raw.id, fileName: raw.fileName, criteria: [], clauses: [], documents: [], text: raw.text, method: 'rules', warnings: [] };
  doc.authority = lines[0]?.slice(0, 90);
  const refM = raw.text.match(/(?:nit|rfp|tender notice|tender|enquiry|request for proposal \(rfp\))\s*(?:no\.?|number|ref\.?)\s*[:.]?\s*([A-Z0-9][A-Z0-9/\-.]{4,})/i);
  doc.ref = refM?.[1]?.replace(/[.,]$/, '');
  const titleLine = logical.find((x) => /^name of (the )?(work|assignment|project)\b/i.test(x.text))?.text;
  doc.title = titleLine?.replace(/^name of (the )?(work|assignment|project)\s*[:\-]?\s*/i, '').trim();

  const noPct = (s: string) => !/%/.test(s);
  const ec = find(/estimated (cost|value)|tender value/, noPct);
  if (ec) doc.estimatedCost = markedMoney(ec.replace(/^.*?(estimated (cost|value)|tender value)/i, ''));
  const emd = find(/\bemd\b|earnest money|bid security/, (s) => noPct(s) && markedMoney(s) !== undefined);
  if (emd) doc.emd = markedMoney(emd);
  const fee = find(/tender fee|document fee|cost of (tender|bid) document/, (s) => markedMoney(s) !== undefined);
  if (fee) doc.tenderFee = markedMoney(fee);
  const date = (re: RegExp) => { const l = find(re, (s) => !!parseDate(s)); return l ? parseDate(l) : undefined; };
  doc.bidDue = date(/last date|due date|bid submission|submission of bids?|closing date/);
  doc.preBid = date(/pre-?bid/);
  doc.opening = date(/opening/);
  const comp = find(/completion period|time for completion|period of completion|completed within/);
  if (comp) doc.completion = comp.replace(/^.*?(completion period|time for completion|period of completion)\s*[:\-]?\s*/i, '');
  const val = find(/bid validity|validity of (the )?bid|valid for/);
  const vm = val?.match(/(\d+)\s*days/i);
  if (vm) doc.bidValidityDays = +vm[1];

  for (const { text, section: sec } of sentences) {
    const l = text.toLowerCase();
    if (/performance (bank )?(guarantee|security)|\bpbg\b/.test(l)) {
      const p = l.match(/(\d+(?:\.\d+)?)\s*%/);
      if (p && doc.pbgPct === undefined) doc.pbgPct = +p[1];
    }
    if (/liquidated damages|\bld\b/.test(l) && doc.ldPctPerWeek === undefined) {
      const p = l.match(/(\d+(?:\.\d+)?)\s*%[^.;]{0,40}?per (week|day|month)/);
      if (p) {
        doc.ldPctPerWeek = p[2] === 'day' ? +p[1] * 7 : p[2] === 'month' ? +p[1] / 4.33 : +p[1];
        const cap = l.match(/(?:maximum|max\.?|ceiling|cap(?:ped)?|up to|subject to)[^%]{0,40}?(\d+(?:\.\d+)?)\s*%/);
        doc.ldCapPct = cap ? +cap[1] : null;
      }
    }
    if (/payment/.test(l) && !doc.paymentText && /%|days/.test(l)) {
      doc.paymentText = text;
      const d = l.match(/within\s+(\d+)\s*days/);
      if (d) doc.paymentDays = +d[1];
    }
    if (/warranty|defect liability|guarantee period/.test(l) && !doc.warrantyText && !/bank guarantee/.test(l)) doc.warrantyText = text;
    if (/\bfirm\b|no price variation|price variation (shall not|is not|will not)|without (any )?price variation/.test(l)) doc.firmPrice = true;
    if (/(mse|micro and small|udyam)[^.]*exempt|exempt[^.]*(mse|micro)|\(mses? exempted\)/.test(l)) doc.mseExempt = true;
    if (/consortium|joint venture|\bjv\b/.test(l) && sec !== 'docs') {
      if (/not (be )?(allowed|permitted|accepted)/.test(l)) doc.consortiumAllowed = false;
      else if (/allowed|permitted|accepted/.test(l)) doc.consortiumAllowed = true;
    }

    if (sec === 'docs') { if (text.length > 3) doc.documents.push(text.replace(/[.;]$/, '')); continue; }
    if (sec === 'comm') doc.clauses.push(text);
    else if (/liability|indemnif|revenue share|uptime|penalty|reject any or all|blacklist|risk and cost|arbitration/.test(l)) doc.clauses.push(text);
    if (anyElig && sec !== 'elig') continue;
    const c = criterionFrom(text);
    if (c) doc.criteria.push(c);
  }

  // attach "similar work means ..." to the experience criterion
  const simIdx = doc.criteria.findIndex((c) => c.type === 'other' && /similar work/i.test(c.text) && /mean|defined/i.test(c.text));
  const exp = doc.criteria.find((c) => c.type === 'experience');
  if (simIdx >= 0) {
    const def = doc.criteria[simIdx].text.replace(/^.*?similar works?\s*(?:shall\s+)?(?:means?|is defined as|refers to)\s*/i, '').replace(/[.;]$/, '');
    if (exp) { exp.similarWork = def; doc.criteria.splice(simIdx, 1); }
  }
  doc.criteria = doc.criteria.filter((c) => c.type !== 'other' || c.text.length > 30);

  if (!doc.estimatedCost) doc.warnings.push('Estimated cost not found; experience and turnover thresholds given as % cannot be checked.');
  if (!doc.bidDue) doc.warnings.push('Bid due date not found.');
  if (!doc.criteria.length) doc.warnings.push('No eligibility criteria found. Try AI extraction.');
  return doc;
}

function criterionFrom(text: string): Criterion | null {
  const l = text.toLowerCase();
  const base = (type: CriterionType): Criterion => ({ id: uid('c'), type, text: text.replace(/^[a-z0-9]{1,3}[.)]\s*(?:\d+\s)?/i, '').trim() });
  const pctEst = l.match(/(\d+(?:\.\d+)?)\s*%\s*of (?:the )?estimated/);
  const yearsM = l.match(/(?:last|preceding|past)\s+(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+(?:financial\s+)?years/);
  if (/turnover/.test(l)) {
    const c = base('turnover');
    if (pctEst) c.pctOfEstimate = +pctEst[1];
    else c.amount = markedMoney(text.replace(/^.*?turnover/i, ''));
    if (yearsM) c.years = num(yearsM[1]);
    return c;
  }
  if (/net ?worth/.test(l)) {
    const c = base('networth');
    c.amount = /positive/.test(l) ? 0 : markedMoney(text.replace(/^.*?net ?worth/i, '')) ?? 0;
    return c;
  }
  const slabs = [...l.matchAll(/\b(one|two|three|four|[1-4])\s+(?:similar\s+)?(?:completed\s+)?works?\b[^%]{0,90}?(\d+(?:\.\d+)?)\s*%/g)]
    .map((m) => ({ count: num(m[1]), pct: +m[2] }));
  if (slabs.length || (/similar works?/.test(l) && /completed|executed|experience/.test(l) && !/means|defined/.test(l))) {
    const c = base('experience');
    c.slabs = slabs;
    if (yearsM) c.years = num(yearsM[1]);
    if (!slabs.length) c.amount = markedMoney(text);
    return c;
  }
  if (/local content|class-?i local|make in india/.test(l)) {
    const c = base('local-content');
    const p = l.match(/(\d+)\s*%/);
    c.pctOfEstimate = p ? +p[1] : 50;
    return c;
  }
  if (/manufacturer'?s? authori[sz]ation|\bmaf\b|oem/.test(l) && /authori[sz]/.test(l)) {
    const c = base('oem');
    c.keyword = (l.match(/(?:from|of) (?:the )?([a-z0-9 -]{2,30}?)\s*oem/) || [])[1]?.trim() || 'OEM';
    return c;
  }
  const certs = [...new Set((text.match(/\biso\s?\d{4,5}(?::\d{4})?|\bbis\b|\bcea\b|\balmm\b[^,.;]*?list-?\s?[iv]+|\balmm\b|\bmnre\b|\btec\b|\bce\s?mark/gi) || []).map((x) => x.trim()))];
  if (certs.length && /certif|shall|must|mandatory|comply|possess|list/.test(l)) {
    const c = base('certification');
    c.keyword = certs.join(', ');
    return c;
  }
  if (/gst|pan\b|registration|licen[cs]e/.test(l) && /shall|must|should|valid/.test(l)) return base('registration');
  if (/similar work/.test(l) || /shall|must|should|mandatory|eligible/.test(l)) return base('other');
  return null;
}
