// Exports: bid/no-bid memo (Markdown and printable HTML) and a pipeline workbook (Excel).

import type { CompanyProfile, FitResult, TenderEvaluation, WinModel } from './types';
import { fmtMoney, fmtShort } from './util';
import { drivers } from './winmodel';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface MemoExtras { summary: string; winThemes: string[]; risks: string[]; actions: string[]; model: string }

export function memoMarkdown(ev: TenderEvaluation, p: CompanyProfile, ai?: MemoExtras | null, letter?: string | null): string {
  const d = ev.doc;
  const L: string[] = [];
  const row = (c: unknown[]) => L.push(`| ${c.map((x) => String(x ?? '').replace(/\|/g, '/')).join(' | ')} |`);
  const head = (c: string[]) => { row(c); L.push(`|${c.map(() => '---').join('|')}|`); };
  L.push(`# Bid / no-bid: ${d.title ?? d.fileName}`, '', `${d.authority ?? ''} · ${d.ref ?? ''} · prepared for ${p.name} by BidPilot`, '');
  L.push(`## Decision: ${ev.decision} (score ${ev.score}/100)`, '', ev.headline, '', ...ev.reasons.map((r) => `- ${r}`), '');
  head(['Key fact', 'Value']);
  row(['Estimated cost', fmtShort(d.estimatedCost)]); row(['EMD', `${fmtShort(d.emd)}${d.mseExempt ? ' (MSEs exempt)' : ''}`]);
  ev.calendar.forEach((c) => row([c.label, `${c.date} (${c.daysLeft} days)`]));
  if (d.pbgPct !== undefined) row(['Performance security', `${d.pbgPct}%`]);
  if (d.ldPctPerWeek !== undefined) row(['Liquidated damages', `${d.ldPctPerWeek}% per week, cap ${d.ldCapPct === null ? 'none stated' : d.ldCapPct + '%'}`]);
  if (d.paymentText) row(['Payment', d.paymentText]);
  if (ev.priceBand) row(['Price-to-win', `${fmtShort(ev.priceBand.target)} (${Math.round(ev.priceBand.ratio * 100)}% of estimate); band ${fmtShort(ev.priceBand.low)}–${fmtShort(ev.priceBand.high)}`]);
  if (ev.winProb !== undefined) row(['Predicted win chance', `${Math.round(ev.winProb * 100)}%`]);
  if (ai) {
    L.push('', '## Memo for management', '', ai.summary, '', 'Why we can win:', ...ai.winThemes.map((x) => `- ${x}`), '', 'Risks and mitigation:', ...ai.risks.map((x) => `- ${x}`), '', 'Next steps:', ...ai.actions.map((x) => `- ${x}`), '', `_Drafted by ${ai.model}; check before sending._`);
  }
  L.push('', '## Score', ''); head(['Part', 'Score', 'Weight', 'Note']); ev.parts.forEach((x) => row([x.label, x.score, x.weight, x.note]));
  L.push('', '## Eligibility', ''); head(['Criterion', 'Status', 'Required', 'Our evidence']); ev.checks.forEach((c) => row([c.criterion.text, c.status, c.required, c.evidence]));
  L.push('', '## Contract risks', ''); head(['Severity', 'Area', 'Finding', 'Ask']); ev.risks.forEach((r) => row([r.severity, r.area, r.finding, r.ask]));
  L.push('', '## Pre-bid queries', '', ...ev.queries.map((q, i) => `${i + 1}. ${q}`));
  if (letter) L.push('', '## Draft pre-bid letter', '', '```', letter, '```');
  L.push('', '## Document checklist', '', ...ev.checklist.map((c) => `- [${c.have ? 'x' : ' '}] ${c.item}${c.have === null ? ' (to obtain)' : c.have === false ? ' (missing)' : ''}`));
  return L.join('\n');
}

export function memoHtml(ev: TenderEvaluation, p: CompanyProfile, ai?: MemoExtras | null, letter?: string | null): string {
  const d = ev.doc;
  const cls = (s: string) => ({ Meets: 'ok', Gap: 'bad', 'Needs evidence': 'warn', Partial: 'warn', High: 'bad', Medium: 'warn', Low: '' }[s] ?? '');
  const dec = { Bid: '#1b7a3d', 'Bid with conditions': '#b06d00', 'Consortium / partner': '#2f5d8a', 'No-bid': '#b3261e' }[ev.decision];
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bid memo – ${esc(d.title ?? d.fileName)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;600&family=IBM+Plex+Serif:wght@600&display=swap" rel="stylesheet">
<style>@page{size:A4;margin:14mm}body{font:13px/1.5 "IBM Plex Sans",system-ui,sans-serif;color:#14212b;margin:0}main{max-width:1000px;margin:0 auto;padding:28px 24px}
h1,h2{font-family:"IBM Plex Serif",Georgia,serif;line-height:1.15}h1{font-size:28px;margin:6px 0}h2{font-size:19px;margin:26px 0 8px;border-top:2px solid #14212b;padding-top:8px}
.dec{display:inline-block;color:#fff;background:${dec};padding:4px 12px;font-weight:600}.meta{color:#5b6b76}
table{border-collapse:collapse;width:100%;font-size:12px}th,td{border-bottom:1px solid #d7dee3;padding:6px 7px;text-align:left;vertical-align:top}th{background:#f1f5f7}
.ok{color:#1b7a3d;font-weight:600}.bad{color:#b3261e;font-weight:600}.warn{color:#9a6200;font-weight:600}pre{white-space:pre-wrap;background:#f6f8f9;padding:12px}
@media print{h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body><main>
<span class="dec">${esc(ev.decision)} · ${ev.score}/100</span>
<h1>${esc(d.title ?? d.fileName)}</h1><div class="meta">${esc(d.authority ?? '')} · ${esc(d.ref ?? '')} · prepared for ${esc(p.name)} with BidPilot</div>
<p><strong>${esc(ev.headline)}</strong></p><ul>${ev.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
<table><tbody>
<tr><th>Estimated cost</th><td>${fmtShort(d.estimatedCost)}</td><th>EMD</th><td>${fmtShort(d.emd)}${d.mseExempt ? ' (MSEs exempt)' : ''}</td></tr>
${ev.calendar.map((c) => `<tr><th>${esc(c.label)}</th><td colspan="3">${esc(c.date)} · ${c.daysLeft} days</td></tr>`).join('')}
${ev.priceBand ? `<tr><th>Price-to-win</th><td colspan="3">${fmtShort(ev.priceBand.target)} (${Math.round(ev.priceBand.ratio * 100)}% of estimate) · band ${fmtShort(ev.priceBand.low)}–${fmtShort(ev.priceBand.high)} · win chance ${Math.round((ev.winProb ?? 0) * 100)}%</td></tr>` : ''}
</tbody></table>
${ai ? `<h2>Memo for management</h2><p>${esc(ai.summary)}</p><p><strong>Why we can win</strong></p><ul>${ai.winThemes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p><strong>Risks and mitigation</strong></p><ul>${ai.risks.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p><strong>Next steps</strong></p><ul>${ai.actions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><p class="meta">Drafted by ${esc(ai.model)}. Check before sending.</p>` : ''}
<h2>Score</h2><table><thead><tr><th>Part</th><th>Score</th><th>Weight</th><th>Note</th></tr></thead><tbody>${ev.parts.map((x) => `<tr><td>${esc(x.label)}</td><td>${x.score}</td><td>${x.weight}</td><td>${esc(x.note)}</td></tr>`).join('')}</tbody></table>
<h2>Eligibility</h2><table><thead><tr><th>Criterion</th><th>Status</th><th>Required</th><th>Our evidence</th></tr></thead><tbody>${ev.checks.map((c) => `<tr><td>${esc(c.criterion.text)}</td><td class="${cls(c.status)}">${esc(c.status)}</td><td>${esc(c.required)}</td><td>${esc(c.evidence)}</td></tr>`).join('')}</tbody></table>
<h2>Contract risks</h2><table><thead><tr><th>Severity</th><th>Area</th><th>Finding</th><th>Ask</th></tr></thead><tbody>${ev.risks.map((r) => `<tr><td class="${cls(r.severity)}">${r.severity}</td><td>${esc(r.area)}</td><td>${esc(r.finding)}</td><td>${esc(r.ask)}</td></tr>`).join('')}</tbody></table>
<h2>Pre-bid queries</h2><ol>${ev.queries.map((q) => `<li>${esc(q)}</li>`).join('')}</ol>
${letter ? `<h2>Draft pre-bid letter</h2><pre>${esc(letter)}</pre>` : ''}
<h2>Document checklist</h2><ul>${ev.checklist.map((c) => `<li>${c.have ? '✓' : c.have === false ? '✗' : '○'} ${esc(c.item)}${c.have === null ? ' (to obtain)' : c.have === false ? ' (missing)' : ''}</li>`).join('')}</ul>
<p class="meta">Machine-assisted analysis. BD, finance and legal must confirm before submission.</p></main></body></html>`;
}

export function pipelineWorkbook(ranked: FitResult[], evals: TenderEvaluation[], model: WinModel | null, XLSX: any): any {
  const wb = XLSX.utils.book_new();
  const add = (name: string, rows: unknown[][], w?: number[]) => { const ws = XLSX.utils.aoa_to_sheet(rows); if (w) ws['!cols'] = w.map((x) => ({ wch: x })); XLSX.utils.book_append_sheet(wb, ws, name); };
  add('Pipeline', [['Priority', 'Fit score', 'Win %', 'Expected value', 'Tender ID', 'Title', 'Authority', 'Category', 'State', 'Value', 'Due date', 'Days left', 'Reasons'],
    ...ranked.map((r) => [r.priority, r.fitScore, Math.round(r.winProb * 100), Math.round(r.expectedValue), r.tender.id, r.tender.title, r.tender.authority, r.tender.category, r.tender.state, r.tender.value, r.tender.dueDate, r.daysLeft, r.reasons.map((x) => x.label).join('; ')])],
    [9, 8, 7, 14, 24, 50, 30, 18, 12, 14, 11, 8, 80]);
  add('Bid decisions', [['Tender', 'Ref', 'Decision', 'Score', 'Win %', 'Price target', 'Bid due', 'Headline'],
    ...evals.map((e) => [e.doc.title ?? e.doc.fileName, e.doc.ref ?? '', e.decision, e.score, e.winProb !== undefined ? Math.round(e.winProb * 100) : '', e.priceBand ? Math.round(e.priceBand.target) : '', e.doc.bidDue ?? '', e.headline])], [50, 26, 18, 7, 7, 14, 11, 70]);
  add('Eligibility', [['Tender', 'Type', 'Criterion', 'Status', 'Required', 'Evidence'], ...evals.flatMap((e) => e.checks.map((c) => [e.doc.ref ?? e.doc.fileName, c.criterion.type, c.criterion.text, c.status, c.required, c.evidence]))], [24, 12, 70, 14, 40, 70]);
  add('Risks', [['Tender', 'Severity', 'Area', 'Finding', 'Ask'], ...evals.flatMap((e) => e.risks.map((r) => [e.doc.ref ?? e.doc.fileName, r.severity, r.area, r.finding, r.ask]))], [24, 9, 18, 70, 70]);
  add('Pre-bid queries', [['Tender', '#', 'Query'], ...evals.flatMap((e) => e.queries.map((q, i) => [e.doc.ref ?? e.doc.fileName, i + 1, q]))], [24, 4, 110]);
  add('Checklist', [['Tender', 'Document', 'Status'], ...evals.flatMap((e) => e.checklist.map((c) => [e.doc.ref ?? e.doc.fileName, c.item, c.have ? 'Ready' : c.have === false ? 'Missing' : 'To obtain']))], [24, 80, 10]);
  if (model) add('Win model', [['Trained on', model.trainedOn], ['Win rate', model.winRate], ['Leave-one-out accuracy', model.accuracy], ['Baseline accuracy', model.baseline], [], ['Driver', 'Explanation'], ...drivers(model).map((d) => [d.feature, d.text])], [40, 90]);
  return wb;
}

export const inr = fmtMoney;
