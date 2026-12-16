// BidPilot CLI: run the pipeline on a folder (profile JSON, tender list CSV/XLSX, bid history CSV/XLSX, tender documents).
//
//   npx tsx cli/analyze.ts samples --out sample-outputs --date 2026-12-16 [--ai]
//
// Writes pipeline.xlsx, analysis.json and one bid memo per tender document (HTML + Markdown).

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import * as E from '../src/engine';
import { anthropicLLM, openAiCompatibleLLM, type LLM } from '../src/ai/llm';
import { bidMemo } from '../src/ai/tasks';

const args = process.argv.slice(2);
const opt = (n: string) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const inputs = args.filter((a, i) => !a.startsWith('--') && !['--out', '--date'].includes(args[i - 1]));
if (!inputs.length) { console.error('Usage: tsx cli/analyze.ts <folder|files...> [--out dir] [--date YYYY-MM-DD] [--ai]'); process.exit(1); }
const walk = (p: string): string[] => (statSync(p).isDirectory() ? readdirSync(p).flatMap((f) => walk(join(p, f))) : [p]);
const files = inputs.flatMap(walk).filter((f) => [...E.SUPPORTED, 'json'].includes((f.split('.').pop() || '').toLowerCase()) && !/\.md$/.test(f)).sort();
const out = opt('out') ?? 'out';
const settings = { ...E.DEFAULT_SETTINGS, ...(opt('date') ? { analysisDate: opt('date')! } : {}) };
const llm: LLM | null = args.includes('--ai')
  ? process.env.LLM_BASE_URL ? openAiCompatibleLLM(process.env.LLM_BASE_URL, process.env.LLM_API_KEY ?? '', process.env.LLM_MODEL ?? 'gpt-4o-mini')
  : process.env.ANTHROPIC_API_KEY ? anthropicLLM(process.env.ANTHROPIC_API_KEY, process.env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5') : null
  : null;

const deps = { pdfjs: await import('pdfjs-dist/legacy/build/pdf.mjs'), XLSX, mammoth };
let profile: E.CompanyProfile | null = null;
let open: E.OpenTender[] = [];
let bids: E.PastBid[] = [];
const docs: E.TenderDoc[] = [];
for (const f of files) {
  const ext = (f.split('.').pop() || '').toLowerCase();
  if (ext === 'json') { profile = E.parseProfile(readFileSync(f, 'utf8')); console.log(`  profile        ${basename(f)}`); continue; }
  const b = readFileSync(f);
  const raw = await E.parseFile(basename(f), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), deps);
  if (['csv', 'xlsx', 'xls', 'xlsm'].includes(ext)) {
    const pb = E.gridToPastBids(raw.tables[0]);
    if (pb.length) { bids = pb; console.log(`  bid history    ${basename(f)} (${pb.length})`); continue; }
    open = E.gridToOpenTenders(raw.tables[0]); console.log(`  tender list    ${basename(f)} (${open.length})`); continue;
  }
  docs.push(E.extractTender(raw)); console.log(`  tender doc     ${basename(f)}`);
}
if (!profile) { console.error('No company profile JSON found.'); process.exit(1); }
const model = bids.length ? E.trainWinModel(bids, profile) : null;
const ranked = E.rankTenders(open, profile, model, settings);
const evals = docs.map((d) => E.evaluateTender(d, profile!, settings, model));
mkdirSync(out, { recursive: true });
XLSX.writeFile(E.pipelineWorkbook(ranked, evals, model, XLSX), join(out, 'pipeline.xlsx'));
for (const ev of evals) {
  const memo = llm ? await bidMemo(ev, profile, llm).catch((e) => { console.warn('  AI memo failed:', e.message); return null; }) : null;
  const slug = (ev.doc.ref ?? ev.doc.fileName).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
  writeFileSync(join(out, `bid-memo-${slug}.html`), E.memoHtml(ev, profile, memo));
  writeFileSync(join(out, `bid-memo-${slug}.md`), E.memoMarkdown(ev, profile, memo));
  console.log(`  ${ev.decision.padEnd(22)} ${String(ev.score).padStart(3)}  ${ev.doc.ref}`);
}
writeFileSync(join(out, 'analysis.json'), JSON.stringify({
  settings, model: model && { trainedOn: model.trainedOn, winRate: model.winRate, accuracy: model.accuracy, baseline: model.baseline, drivers: E.drivers(model) },
  ranked: ranked.map((r) => ({ ...r.tender, priority: r.priority, fitScore: r.fitScore, winProb: r.winProb, daysLeft: r.daysLeft, reasons: r.reasons })),
  evaluations: evals.map(({ doc: { text, ...doc }, ...e }) => ({ ...e, doc })),
}, null, 2));
console.log(`\n${ranked.filter((r) => r.priority === 'Pursue').length} of ${ranked.length} tenders to pursue · outputs in ${out}/`);
