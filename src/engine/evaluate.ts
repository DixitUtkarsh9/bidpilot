// Deep check of one tender against the company profile: eligibility, risky clauses,
// bid/no-bid score, pre-bid queries, document checklist, key dates and price band.

import type { CompanyProfile, CriterionCheck, Decision, RiskFlag, ScorePart, Settings, TenderDoc, TenderEvaluation, WinModel } from './types';
import { avgTurnover, capabilityFit, clientTypeOf, coverage, isSimilar } from './fit';
import { daysBetween } from './discovery';
import { expectedCompetitors, nearestCategory, priceToWin } from './winmodel';
import { fmtShort } from './util';

const cr = (n: number) => fmtShort(n);

export function evaluateTender(doc: TenderDoc, p: CompanyProfile, s: Settings, model: WinModel | null): TenderEvaluation {
  const est = doc.estimatedCost;
  const nowYear = +s.analysisDate.slice(0, 4);
  const checks: CriterionCheck[] = doc.criteria.map((c) => {
    const ck = (status: CriterionCheck['status'], required: string, evidence: string, mandatory = true): CriterionCheck => ({ criterion: c, status, required, evidence, mandatory });
    switch (c.type) {
      case 'turnover': {
        const need = c.amount ?? (c.pctOfEstimate && est ? (c.pctOfEstimate / 100) * est : undefined);
        const have = avgTurnover(p, c.years ?? 3);
        if (need === undefined) return ck('Needs evidence', `${c.pctOfEstimate ?? '?'}% of estimated cost`, `Average turnover ${cr(have)}; estimated cost not found`);
        return ck(have >= need ? 'Meets' : 'Gap', `Average turnover ≥ ${cr(need)}`, `Average of last ${c.years ?? 3} FY: ${cr(have)} (${p.turnover.map((t) => `${t.fy}: ${cr(t.amount)}`).join(', ')})`);
      }
      case 'networth':
        return ck(p.netWorth >= (c.amount ?? 0) && p.netWorth > 0 ? 'Meets' : 'Gap', c.amount ? `Net worth ≥ ${cr(c.amount)}` : 'Positive net worth', `Net worth ${cr(p.netWorth)}`);
      case 'experience': {
        const since = nowYear - (c.years ?? 7);
        const similar = p.experience.filter((e) => e.year >= since && isSimilar(c.similarWork, e, doc.title).ok).sort((a, b) => b.value - a.value);
        if (!c.slabs?.length) {
          const need = c.amount ?? 0;
          const ok = similar.some((e) => e.value >= need);
          return ck(ok ? 'Meets' : similar.length ? 'Partial' : 'Gap', need ? `One similar work ≥ ${cr(need)}` : 'Similar work experience', similar.length ? similar.map((e) => `${e.title} (${cr(e.value)}, ${e.year})`).join('; ') : 'No similar works on record');
        }
        if (!est) return ck('Needs evidence', 'Slabs as % of estimated cost', 'Estimated cost not found');
        const results = c.slabs.map((sl) => {
          const thr = (sl.pct / 100) * est;
          const q = similar.filter((e) => e.value >= thr);
          return { sl, thr, q, ok: q.length >= sl.count };
        });
        const pass = results.find((r) => r.ok);
        const required = results.map((r) => `${r.sl.count} × ≥ ${cr(r.thr)}`).join(' or ');
        if (pass) return ck('Meets', required, `Qualifies on ${pass.sl.count} work${pass.sl.count > 1 ? 's' : ''} ≥ ${cr(pass.thr)}: ${pass.q.slice(0, pass.sl.count).map((e) => `${e.title} (${cr(e.value)}, ${e.year})`).join('; ')}`);
        const best = similar[0];
        return ck('Gap', required, similar.length
          ? `Similar works found but below thresholds; largest ${best.title} (${cr(best.value)})`
          : `No completed work matches "${c.similarWork ?? doc.title}" since ${since}`);
      }
      case 'certification': {
        const keys = (c.keyword ?? '').split(/,\s*/).filter(Boolean);
        const missing = keys.filter((k) => !p.certifications.some((h) => h.toLowerCase().replace(/\s/g, '').includes(k.toLowerCase().replace(/\s|:\d{4}/g, '').replace(/list-?[iv]+/, ''))));
        const productCert = keys.every((k) => /bis|cea|almm|mnre|type test/i.test(k));
        if (!missing.length) return ck('Meets', keys.join(', '), `Held: ${p.certifications.filter((h) => keys.some((k) => h.toLowerCase().includes(k.toLowerCase().split(':')[0]))).join(', ')}`);
        if (productCert) return ck('Needs evidence', keys.join(', '), 'Product certificates come from the OEM / module supplier: collect them before bid submission');
        return ck('Gap', keys.join(', '), `Not held: ${missing.join(', ')}`);
      }
      case 'oem': {
        const hit = p.oemAuthorizations.find((o) => coverage(c.keyword ?? '', o) >= 0.5 || coverage(c.text, o) >= 0.6);
        return ck(hit ? 'Meets' : 'Gap', `${c.keyword && c.keyword !== 'OEM' ? c.keyword.toUpperCase() + ' ' : ''}OEM authorisation`, hit ? `On file: ${hit}` : 'No authorisation on file from this OEM type');
      }
      case 'local-content':
        return ck(p.localContentPct >= (c.pctOfEstimate ?? 50) ? 'Meets' : 'Gap', `Local content ≥ ${c.pctOfEstimate ?? 50}%`, `Declared local content ${p.localContentPct}%`);
      case 'registration':
        return ck('Needs evidence', 'Statutory registration', 'Confirm the certificate is current');
      default:
        return ck('Needs evidence', 'Read and confirm', 'Informational or non-standard clause', false);
    }
  });

  // ------------------------------------------------------------ risks
  const risks: RiskFlag[] = [];
  const add = (severity: RiskFlag['severity'], area: string, finding: string, ask: string) => risks.push({ id: `R${risks.length + 1}`, severity, area, finding, ask });
  const txt = doc.text.toLowerCase();
  const daysLeft = doc.bidDue ? daysBetween(s.analysisDate, doc.bidDue) : NaN;
  if (Number.isFinite(daysLeft) && daysLeft < 0) add('High', 'Timeline', `Bid due date ${doc.bidDue} has passed.`, 'Ask whether the due date has been extended.');
  else if (Number.isFinite(daysLeft) && daysLeft < s.minDaysToPrepare) add('High', 'Timeline', `Only ${daysLeft} days to the bid due date (${doc.bidDue}); bid preparation usually needs ${s.minDaysToPrepare}+.`, 'Request a two-week extension of the bid due date.');
  if (doc.ldPctPerWeek !== undefined) {
    if (doc.ldCapPct === null) add('High', 'Liquidated damages', `LD of ${doc.ldPctPerWeek}% per week with no maximum stated.`, 'Request a cap on liquidated damages at 5% (or at most 10%) of the contract value.');
    else if ((doc.ldCapPct ?? 0) > 10) add('Medium', 'Liquidated damages', `LD cap of ${doc.ldCapPct}% is above the usual 10%.`, 'Request the LD cap be reduced to 10% of contract value.');
    else if (doc.ldPctPerWeek >= 1) add('Low', 'Liquidated damages', `LD accrues fast at ${doc.ldPctPerWeek}% per week (cap ${doc.ldCapPct}%).`, 'Request LD of 0.5% per week.');
  }
  if (doc.pbgPct !== undefined && doc.pbgPct > p.maxPbgPct) add(doc.pbgPct >= 10 ? 'Medium' : 'Low', 'Performance security', `Performance security of ${doc.pbgPct}% is above the company limit of ${p.maxPbgPct}%; it blocks bank limits for the whole term.`, `Request performance security of ${Math.min(5, p.maxPbgPct)}% of contract value.`);
  if (doc.paymentDays !== undefined && doc.paymentDays > p.maxPaymentDays) add(doc.paymentDays >= 90 ? 'High' : 'Medium', 'Payment', `Payment within ${doc.paymentDays} days, longer than the company limit of ${p.maxPaymentDays} days.`, `Request payment within ${Math.min(30, p.maxPaymentDays)} days of invoice.`);
  if (/instal+ments?|after the first year|during the [\w-]+ (o&m|operation)|deferred/.test(doc.paymentText?.toLowerCase() ?? '')) add('Medium', 'Payment', 'Part of the payment is deferred across the O&M period, tying up working capital for years.', 'Request that deferred payments be backed by a payment security mechanism, or a higher share paid on commissioning.');
  if (doc.firmPrice) add(/lithium|cell|copper|steel|aluminium|commodity/.test(txt) ? 'Medium' : 'Low', 'Price variation', 'Firm price with no price variation clause; commodity swings (steel, copper, cells) fall on the bidder.', 'Request a price variation clause linked to published indices for major materials.');
  if (/unlimited|without limit/.test(txt) && /liabilit|indemnif/.test(txt)) add('High', 'Liability', 'Unlimited liability / indemnity.', 'Request that total liability be capped at 100% of the contract value, excluding indirect and consequential losses.');
  if (/revenue share|share of (the )?(gross )?revenue/.test(txt)) add('Medium', 'Business model', 'Revenue share payable to the authority on operations.', 'Ask for the expected utilisation data and a minimum-revenue guarantee or lower share for the first two years.');
  if (/uptime|availability of/.test(txt) && /penalt/.test(txt)) add('Medium', 'Service levels', 'Uptime commitment with penalties during O&M.', 'Ask for exclusions (grid outage, vandalism, force majeure) in the uptime calculation.');
  if (/efficiency/.test(txt) && /penalt/.test(txt) && /guarantee/.test(txt)) add('Medium', 'Performance guarantee', 'Guaranteed performance with penalties for shortfall.', 'Ask for the test procedure and measurement tolerance for performance guarantees.');
  if (/reject any or all bids/.test(txt)) add('Low', 'Process', 'Authority may reject bids without assigning a reason.', 'No action; standard clause.');
  if ((doc.bidValidityDays ?? 0) >= 180) add('Low', 'Bid validity', `Bid validity of ${doc.bidValidityDays} days locks prices for six months.`, 'Request bid validity of 120 days.');

  // ------------------------------------------------------------ scoring
  const mandatory = checks.filter((c) => c.mandatory);
  const gaps = mandatory.filter((c) => c.status === 'Gap');
  const evidence = mandatory.filter((c) => c.status === 'Needs evidence' || c.status === 'Partial');
  const eligScore = gaps.length ? 0 : Math.max(40, 100 - 10 * evidence.length);
  const fit = capabilityFit(`${doc.title ?? ''} ${checks.find((c) => c.criterion.similarWork)?.criterion.similarWork ?? ''}`, p);
  const home = p.states.some((st) => (doc.title ?? doc.text.slice(0, 1500)).toLowerCase().includes(st.toLowerCase()));
  const fitScore = Math.round(Math.min(100, fit * 85 + (home ? 15 : 0)));
  let commercial = 100;
  const notes: string[] = [];
  if (doc.pbgPct !== undefined && doc.pbgPct > p.maxPbgPct) { commercial -= 15; notes.push(`PBG ${doc.pbgPct}%`); }
  if (doc.paymentDays !== undefined && doc.paymentDays > p.maxPaymentDays) { commercial -= 20; notes.push(`payment ${doc.paymentDays} days`); }
  if (risks.some((r) => r.area === 'Payment' && /deferred/.test(r.finding))) { commercial -= 15; notes.push('deferred payments'); }
  if (doc.firmPrice) { commercial -= 10; notes.push('firm price'); }
  if (risks.some((r) => r.area === 'Business model')) { commercial -= 10; notes.push('revenue share'); }
  const turnover = avgTurnover(p);
  if (est && turnover && est / turnover > 0.8) { commercial -= 15; notes.push('large vs turnover'); }
  commercial = Math.max(0, commercial);
  const sev = (x: string) => risks.filter((r) => r.severity === x).length;
  const riskScore = Math.max(0, 100 - 25 * sev('High') - 10 * sev('Medium') - 3 * sev('Low'));

  let winProb: number | undefined;
  let priceBand: TenderEvaluation['priceBand'] = null;
  if (model && est) {
    const simDef = doc.criteria.find((c) => c.similarWork)?.similarWork ?? '';
    const cat = nearestCategory(model, `${doc.title ?? ''} ${simDef}`);
    const x = { category: cat ?? doc.title ?? '', clientType: clientTypeOf(doc.authority ?? ''), value: est, competitors: expectedCompetitors(model, cat) };
    const { curve, best } = priceToWin(model, x, p, s.costRatio);
    winProb = best.winProb;
    const near = curve.filter((c) => c.expectedMargin >= best.expectedMargin * 0.9);
    priceBand = { low: near[0].ratio * est, target: best.ratio * est, high: near[near.length - 1].ratio * est, ratio: best.ratio };
  }
  const winScore = Math.round((winProb ?? 0.3) * 100);
  const W = s.weights;
  const parts: ScorePart[] = [
    { label: 'Eligibility', score: eligScore, weight: W.eligibility, note: gaps.length ? `${gaps.length} mandatory gap${gaps.length > 1 ? 's' : ''}` : evidence.length ? `${evidence.length} item(s) need evidence` : 'All criteria met' },
    { label: 'Strategic fit', score: fitScore, weight: W.fit, note: `${Math.round(fit * 100)}% capability match${home ? ', home region' : ''}` },
    { label: 'Commercial terms', score: commercial, weight: W.commercial, note: notes.length ? notes.join(', ') : 'Standard terms' },
    { label: 'Contract risk', score: riskScore, weight: W.risk, note: `${sev('High')} high, ${sev('Medium')} medium, ${sev('Low')} low` },
    { label: 'Win chance', score: winScore, weight: W.win, note: winProb !== undefined ? `${winScore}% at the best price point` : 'No bid history loaded' },
  ];
  const wsum = parts.reduce((a, b) => a + b.weight, 0) || 1;
  const score = Math.round(parts.reduce((a, b) => a + b.score * b.weight, 0) / wsum);

  let decision: Decision;
  const reasons: string[] = [];
  if (Number.isFinite(daysLeft) && daysLeft < 0) { decision = 'No-bid'; reasons.push('Bid submission date has passed.'); }
  else if (gaps.length) {
    decision = doc.consortiumAllowed ? 'Consortium / partner' : 'No-bid';
    reasons.push(`Fails ${gaps.length} mandatory criteri${gaps.length > 1 ? 'a' : 'on'}: ${gaps.map((g) => g.criterion.type.replace('-', ' ')).join(', ')}.`);
    if (doc.consortiumAllowed) reasons.push('The tender allows a consortium, so a partner who meets the missing criteria can make the bid eligible.');
  } else if (score >= 70 && !sev('High')) { decision = 'Bid'; reasons.push(`Meets every mandatory criterion with a bid score of ${score}/100.`); }
  else if (score >= 50) {
    decision = 'Bid with conditions';
    reasons.push(`Eligible, score ${score}/100, but ${sev('High')} high-risk clause${sev('High') === 1 ? '' : 's'} must be addressed through pre-bid queries.`);
  } else { decision = 'No-bid'; reasons.push(`Score ${score}/100 is below the bid threshold of 50.`); }
  if (winProb !== undefined) reasons.push(`Predicted win chance ${Math.round(winProb * 100)}% from ${model!.trainedOn} past bids.`);
  const headline = {
    Bid: `Eligible on every criterion with workable terms${winProb !== undefined ? ` and a ${Math.round(winProb * 100)}% predicted win chance` : ''}.`,
    'Bid with conditions': 'Bid only if the pre-bid queries are accepted.',
    'Consortium / partner': 'Do not bid alone; bid through a consortium with a partner who covers the gaps.',
    'No-bid': 'No-bid.',
  }[decision];

  const queries = [
    ...risks.filter((r) => !/^No action/.test(r.ask)).map((r) => r.ask),
    ...checks.filter((c) => c.criterion.type === 'experience' && c.status !== 'Meets' && c.criterion.similarWork)
      .map((c) => `Clarify whether works of the type "${shortTitle(c.criterion.similarWork!)}" executed for private clients or as part of larger EPC contracts will be accepted as similar work.`),
  ].filter((q, i, a) => a.indexOf(q) === i);

  const checklist = doc.documents.map((item) => {
    const l = item.toLowerCase();
    let have: boolean | null = null;
    if (/turnover|balance sheet|profit|net worth|\bca\b/.test(l)) have = p.turnover.length >= 3;
    else if (/completion|work order|similar|experience|commissioning certificate/.test(l)) have = checks.some((c) => c.criterion.type === 'experience' && c.status === 'Meets');
    else if (/iso/.test(l)) have = p.certifications.some((c) => /iso/i.test(c));
    else if (/oem|manufacturer|maf|authori[sz]ation/.test(l)) have = checks.find((c) => c.criterion.type === 'oem')?.status === 'Meets';
    else if (/local content|class-?i/.test(l)) have = p.localContentPct >= 50;
    else if (/emd|bid security|earnest/.test(l)) have = true;
    else if (/gst|pan/.test(l)) have = true;
    else if (/bis|type test|almm/.test(l)) have = null;
    else if (/consortium/.test(l)) have = null;
    return { item, have };
  });

  const calendar = [
    ['Pre-bid meeting', doc.preBid], ['Bid submission', doc.bidDue], ['Bid opening', doc.opening],
  ].filter(([, d]) => d).map(([label, d]) => ({ label: label as string, date: d as string, daysLeft: daysBetween(s.analysisDate, d as string) }));

  return { doc, checks, risks, parts, score, decision, headline, reasons, queries, checklist, calendar, winProb, priceBand };
}

function shortTitle(t: string): string {
  const x = t.replace(/\s+/g, ' ').split(/[,.]/)[0];
  return x.length > 70 ? x.slice(0, 69) + '…' : x;
}
