// AI tasks on top of the rule engine. The engine computes every number; the model reads what
// the rules missed, writes the documents a BD team sends, and answers questions with sources.

import type { CompanyProfile, Criterion, FitResult, TenderDoc, TenderEvaluation, WinModel } from '../engine/types';
import { fmtShort, uid } from '../engine/util';
import { drivers } from '../engine/winmodel';
import type { LLM } from './llm';
import { parseJsonReply } from './llm';

const SYSTEM = 'You are the head of business development at an Indian B2B infrastructure and green-energy company that bids for PSU, government and corporate tenders. You are precise, commercially sharp and never invent facts: if a document does not state something, you say "not stated".';

export async function extractTenderAI(doc: TenderDoc, llm: LLM, signal?: AbortSignal): Promise<TenderDoc> {
  const prompt = `Extract the key facts from this tender document. Return ONLY JSON:
{"ref":null,"authority":null,"title":null,"estimatedCost":null,"emd":null,"bidDue":"YYYY-MM-DD","preBid":null,"pbgPct":null,"ldPctPerWeek":null,"ldCapPct":null,"paymentDays":null,"firmPrice":null,"mseExempt":null,"consortiumAllowed":null,
 "criteria":[{"type":"turnover|experience|networth|certification|oem|local-content|registration|other","text":"verbatim criterion","amount":null,"pctOfEstimate":null,"years":null,"slabs":[{"count":3,"pct":40}],"similarWork":null,"keyword":null}],
 "documents":["documents to be submitted"]}
Amounts in rupees as plain numbers (1 crore = 10000000). Use null when absent.

FILE: ${doc.fileName}
"""
${doc.text.slice(0, 24000)}
"""`;
  const j = parseJsonReply<any>(await llm.complete(prompt, { system: SYSTEM, maxTokens: 5000, signal }));
  const out: TenderDoc = { ...doc, method: doc.criteria.length ? 'rules+ai' : 'ai', warnings: [] };
  for (const k of ['ref', 'authority', 'title', 'estimatedCost', 'emd', 'bidDue', 'preBid', 'pbgPct', 'ldPctPerWeek', 'paymentDays', 'firmPrice', 'mseExempt', 'consortiumAllowed'] as const) {
    if ((out as any)[k] === undefined && j[k] !== null && j[k] !== undefined) (out as any)[k] = j[k];
  }
  if (out.ldCapPct === undefined && j.ldPctPerWeek != null) out.ldCapPct = j.ldCapPct ?? null;
  if (!doc.criteria.length && Array.isArray(j.criteria)) {
    out.criteria = j.criteria.filter((c: any) => c?.text).map((c: any): Criterion => ({
      id: uid('c'), type: c.type ?? 'other', text: String(c.text), amount: c.amount ?? undefined, pctOfEstimate: c.pctOfEstimate ?? undefined,
      years: c.years ?? undefined, slabs: Array.isArray(c.slabs) ? c.slabs : undefined, similarWork: c.similarWork ?? undefined, keyword: c.keyword ?? undefined,
    }));
  }
  if (!doc.documents.length && Array.isArray(j.documents)) out.documents = j.documents.map(String);
  return out;
}

export function evalFacts(ev: TenderEvaluation, p: CompanyProfile): string {
  const d = ev.doc;
  return [
    `TENDER: ${d.title ?? d.fileName} | ${d.authority ?? ''} | ref ${d.ref ?? '-'}`,
    `Estimated cost ${fmtShort(d.estimatedCost)}, EMD ${fmtShort(d.emd)}, bid due ${d.bidDue ?? '-'}, pre-bid ${d.preBid ?? '-'}`,
    `DECISION (engine): ${ev.decision}, score ${ev.score}/100. ${ev.reasons.join(' ')}`,
    `SCORE PARTS: ${ev.parts.map((x) => `${x.label} ${x.score} (${x.note})`).join('; ')}`,
    `ELIGIBILITY: ${ev.checks.map((c) => `[${c.status}] ${c.criterion.type}: required ${c.required}; evidence ${c.evidence}`).join(' | ')}`,
    `RISKS: ${ev.risks.map((r) => `[${r.severity}] ${r.area}: ${r.finding}`).join(' | ')}`,
    ev.priceBand ? `PRICE-TO-WIN: target ${fmtShort(ev.priceBand.target)} (${Math.round(ev.priceBand.ratio * 100)}% of estimate), band ${fmtShort(ev.priceBand.low)}–${fmtShort(ev.priceBand.high)}; win chance ${Math.round((ev.winProb ?? 0) * 100)}%` : 'PRICE-TO-WIN: no bid history',
    `COMPANY: ${p.name}; avg turnover ${fmtShort(p.turnover.reduce((s, t) => s + t.amount, 0) / Math.max(1, p.turnover.length))}; capabilities ${p.capabilities.join(', ')}; states ${p.states.join(', ')}`,
  ].join('\n');
}

export interface BidMemo { summary: string; winThemes: string[]; risks: string[]; actions: string[]; model: string }

export async function bidMemo(ev: TenderEvaluation, p: CompanyProfile, llm: LLM, signal?: AbortSignal): Promise<BidMemo> {
  const prompt = `Facts computed by the bid engine (authoritative; do not change numbers):
${evalFacts(ev, p)}

Write a bid/no-bid memo for the managing director. Return ONLY JSON:
{"summary":"4-5 sentences: the opportunity, the recommendation and why, the money, what must happen next",
 "winThemes":["3-4 reasons the client should pick us, drawn from our capabilities and experience"],
 "risks":["3-5 risks in plain words with the mitigation"],
 "actions":["5-7 dated next steps up to bid submission, with an owner role (BD, finance, engineering, legal)"]}`;
  const j = parseJsonReply<any>(await llm.complete(prompt, { system: SYSTEM, maxTokens: 2500, signal }));
  const arr = (x: any) => (Array.isArray(x) ? x.map(String) : []);
  return { summary: String(j.summary ?? ''), winThemes: arr(j.winThemes), risks: arr(j.risks), actions: arr(j.actions), model: llm.label };
}

export async function preBidLetter(ev: TenderEvaluation, p: CompanyProfile, llm: LLM, signal?: AbortSignal): Promise<string> {
  const prompt = `Draft a formal pre-bid query letter from ${p.name} to ${ev.doc.authority ?? 'the tendering authority'} for tender ${ev.doc.ref ?? ev.doc.title ?? ''}.
Use these queries, numbered, each quoting the clause it refers to where possible, polite and specific:
${ev.queries.map((q, i) => `${i + 1}. ${q}`).join('\n')}
Context:
${evalFacts(ev, p)}
Return the letter as plain text with a subject line, a short opening, the numbered queries and a sign-off placeholder "[Authorised signatory]".`;
  return llm.complete(prompt, { system: SYSTEM, maxTokens: 2000, signal });
}

export function pipelineFacts(ranked: FitResult[], model: WinModel | null): string {
  return [
    `PIPELINE (${ranked.length} open tenders, ranked):`,
    ...ranked.slice(0, 25).map((r) => `- ${r.priority} | fit ${r.fitScore} | win ${Math.round(r.winProb * 100)}% | ${fmtShort(r.tender.value)} | due ${r.tender.dueDate} (${r.daysLeft} d) | ${r.tender.category} | ${r.tender.title} | ${r.tender.authority}, ${r.tender.state}`),
    model ? `WIN MODEL: trained on ${model.trainedOn} past bids, win rate ${Math.round(model.winRate * 100)}%, leave-one-out accuracy ${Math.round(model.accuracy * 100)}% (baseline ${Math.round(model.baseline * 100)}%). Drivers: ${drivers(model).map((d) => d.text).join(' ')}` : 'WIN MODEL: none',
  ].join('\n');
}

export async function ask(question: string, context: string, history: { role: 'user' | 'assistant'; content: string }[], llm: LLM, onText?: (t: string) => void, signal?: AbortSignal): Promise<string> {
  const convo = history.slice(-8).map((t) => `${t.role.toUpperCase()}: ${t.content}`).join('\n');
  const prompt = `CONTEXT (computed by BidPilot; authoritative):
${context.slice(0, 40000)}

${convo ? `CONVERSATION:\n${convo}\n` : ''}QUESTION: ${question}

Answer in under 200 words. Quote figures from the context and say which tender they come from. If the context does not cover it, say so.`;
  return llm.complete(prompt, { system: SYSTEM, maxTokens: 1500, onText, signal });
}
