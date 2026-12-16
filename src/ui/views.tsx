import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { CompanyProfile, Experience, FitResult, PastBid, Settings, TenderEvaluation, WinModel } from '../engine';
import { clientTypeOf, drivers, expectedCompetitors, fmtShort, nearestCategory, priceToWin } from '../engine';
import type { MemoExtras } from '../engine';
import type { LLM } from '../ai/llm';
import { ask, evalFacts, pipelineFacts } from '../ai/tasks';
import type { AiConfig } from './runtime';
import type { Tab } from './App';

const cls = (s: string) => s.replace(/[^A-Za-z]+/g, '-').replace(/-$/, '');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtDate = (iso: string) => { const d = new Date(iso + 'T00:00:00'); return Number.isNaN(+d) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
const dueText = (d: number) => (d < 0 ? 'Closed' : d === 0 ? 'Due today' : d === 1 ? '1 day left' : `${d} days left`);
const dueCls = (d: number, min: number) => (d < min ? 'due hot' : d < 14 ? 'due warm' : 'due');
const VERDICT_TITLE: Record<string, string> = { 'Consortium / partner': 'Bid with a consortium partner' };
const useWidth = <T extends Element>(fallback: number) => {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || fallback));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fallback]);
  return [ref, w] as const;
};

// ================================================================ icons

const PATHS: Record<string, string> = {
  today: 'M3 17h18M6 13l3-3 3 2 5-5M17 7h3v3',
  pipeline: 'M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v5h-4z',
  decisions: 'M9 11l2 2 4-4M5 4h14v16H5z',
  pricing: 'M3 19c4 0 5-12 9-12s5 12 9 12M3 19h18',
  company: 'M4 20V8l8-4 8 4v12M9 20v-5h6v5M4 20h16',
  ask: 'M5 5h14v10H9l-4 4z',
  settings: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
};
export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  if (name === 'logo') {
    return (
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="#f5a524" />
        <path d="M16 5v4M16 13v4M16 21v4" stroke="#0e1b33" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M8 27L12 5M24 27L20 5" stroke="#0e1b33" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}

// ================================================================ Today

function Runway({ ranked, minDays, today, onOpen }: { ranked: FitResult[]; minDays: number; today: string; onOpen: (r: FitResult) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>(900);
  const [shown, setShown] = useState(false);
  const [tip, setTip] = useState<{ r: FitResult; x: number; y: number } | null>(null);
  useEffect(() => { const t = setTimeout(() => setShown(true), 60); return () => clearTimeout(t); }, []);
  const live = ranked.filter((r) => r.daysLeft >= 0 && r.priority !== 'Skip');
  const skipped = ranked.filter((r) => r.daysLeft >= 0 && r.priority === 'Skip');
  const maxDay = Math.max(28, ...live.map((r) => r.daysLeft), ...skipped.map((r) => r.daysLeft));
  const span = Math.ceil((maxDay + 2) / 7) * 7;
  const H = 210, mid = 96, L = 6, R = 14;
  const x = (d: number) => L + (d / span) * (w - L - R);
  const maxV = Math.max(...live.map((r) => r.tender.value), 1);
  const small = w < 640;
  const rad = (v: number) => (small ? 4 + Math.sqrt(v / maxV) * 8 : 6 + Math.sqrt(v / maxV) * 12);
  const lanes = [0, -1, 1, -2, 2];
  const placed: { r: FitResult; x: number; y: number; rad: number }[] = [];
  [...live].sort((a, b) => (a.priority === b.priority ? b.tender.value - a.tender.value : a.priority === 'Pursue' ? -1 : 1)).forEach((r) => {
    const px = x(r.daysLeft), pr = rad(r.tender.value);
    const lane = lanes.find((ln) => placed.every((p) => p.y !== mid + ln * (small ? 26 : 34) || Math.abs(p.x - px) > p.rad + pr + 3)) ?? lanes[lanes.length - 1];
    placed.push({ r, x: px, y: mid + lane * (small ? 26 : 34), rad: pr });
  });
  const step = w < 460 ? 21 : w < 760 ? 14 : 7;
  const ticks = Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step);
  const key = (e: KeyboardEvent, r: FitResult) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(r); } };
  const dateAt = (d: number) => { const t = new Date(today + 'T00:00:00'); t.setDate(t.getDate() + d); return t.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); };
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg className="rw-svg" viewBox={`0 0 ${w} ${H}`} height={H} role="group" aria-label={`Deadline runway: ${live.length} tenders worth bidding over the next ${span} days`}>
        <rect x={L} y={mid - 84} width={w - L - R} height={168} rx="12" fill="rgba(255,255,255,.035)" />
        <rect x={x(0)} y={mid - 84} width={x(minDays) - x(0)} height={168} rx="12" fill="rgba(255,110,90,.16)" />
        <text x={x(0) + 10} y={mid - 66} style={{ opacity: 0.9 }}>Under {minDays} days to prepare</text>
        <line x1={L + 4} x2={w - R - 4} y1={mid} y2={mid} stroke="#f5a524" strokeOpacity=".45" strokeWidth="2" strokeDasharray="14 10" />
        {ticks.map((d) => (
          <g key={d}>
            <line x1={x(d)} x2={x(d)} y1={mid - 84} y2={mid + 84} stroke="rgba(255,255,255,.08)" />
            <text x={x(d)} y={H - 6} textAnchor={d === 0 ? 'start' : x(d) > w - 40 ? 'end' : 'middle'}>{d === 0 ? 'Today' : dateAt(d)}</text>
          </g>
        ))}
        {skipped.map((r) => <circle key={r.tender.id} cx={x(r.daysLeft)} cy={mid + 76} r="3" fill="rgba(255,255,255,.28)" />)}
        {placed.map((p, i) => (
          <g key={p.r.tender.id} className="m" tabIndex={0} role="button"
            aria-label={`${p.r.tender.title}, ${fmtShort(p.r.tender.value)}, ${dueText(p.r.daysLeft)}, ${p.r.priority}`}
            style={{ transform: shown ? `translate(${p.x}px,${p.y}px)` : `translate(${L}px,${mid}px)`, transitionDelay: `${i * 35}ms` }}
            onClick={() => onOpen(p.r)} onKeyDown={(e) => key(e, p.r)}
            onMouseEnter={() => setTip({ r: p.r, x: p.x, y: p.y })} onMouseLeave={() => setTip(null)} onFocus={() => setTip({ r: p.r, x: p.x, y: p.y })} onBlur={() => setTip(null)}>
            <circle r={p.rad} fill={p.r.priority === 'Pursue' ? '#f5a524' : 'rgba(255,255,255,.1)'} stroke={p.r.priority === 'Pursue' ? '#f5a524' : '#dfe6f3'} strokeWidth="1.6" />
          </g>
        ))}
      </svg>
      {tip && (
        <div className="rw-tip" style={{ left: Math.min(Math.max(0, tip.x - 130), w - 260), top: tip.y > mid ? tip.y - 118 : tip.y + 28 }}>
          <b>{tip.r.tender.title}</b>
          {tip.r.tender.authority}, {tip.r.tender.state}<br />
          {fmtShort(tip.r.tender.value)}, {dueText(tip.r.daysLeft).toLowerCase()}, fit {tip.r.fitScore}, win {pct(tip.r.winProb)}
        </div>
      )}
      <div className="rw-legend">
        <span><i style={{ background: '#f5a524' }} />Pursue</span>
        <span><i style={{ border: '1.6px solid #dfe6f3' }} />Review</span>
        <span><i style={{ background: 'rgba(255,255,255,.28)', width: 6, height: 6 }} />Skipped</span>
        <span>Circle size shows tender value. Select one for details.</span>
      </div>
    </div>
  );
}

export function TodayView({ ranked, evals, model, settings, setSettings, openTender, openDecision, go }: {
  ranked: FitResult[]; evals: TenderEvaluation[]; model: WinModel | null; settings: Settings; setSettings: (s: Settings) => void;
  openTender: (r: FitResult) => void; openDecision: (id: string) => void; go: (t: Tab) => void;
}) {
  const pursue = ranked.filter((r) => r.priority === 'Pursue');
  const value = pursue.reduce((s, r) => s + r.tender.value, 0);
  const expected = pursue.reduce((s, r) => s + r.expectedValue, 0);
  const min = settings.minDaysToPrepare;
  const soon = ranked.filter((r) => r.priority !== 'Skip' && r.daysLeft >= 0).sort((a, b) => a.daysLeft - b.daysLeft);
  const in14 = soon.filter((r) => r.daysLeft <= 14);
  const rushed = soon.filter((r) => r.daysLeft < min).length;
  const v = settings.value;
  const hoursSaved = v.tendersPerMonth * 12 * (v.hoursManual - v.hoursWithTool);
  const timeValue = hoursSaved * v.costPerHour;
  const revenueValue = v.extraBidsPerYear * (model?.winRate ?? 0.3) * v.avgWinValue * (v.marginPct / 100);
  const setV = (k: keyof Settings['value'], x: number) => setSettings({ ...settings, value: { ...v, [k]: x } });
  const order = ['No-bid', 'Consortium / partner', 'Bid with conditions', 'Bid'];
  const waiting = [...evals].sort((a, b) => order.indexOf(a.decision) - order.indexOf(b.decision) || (a.calendar.find((c) => /submission/i.test(c.label))?.daysLeft ?? 99) - (b.calendar.find((c) => /submission/i.test(c.label))?.daysLeft ?? 99));
  return (
    <>
      <section className="runway" aria-labelledby="rw-h">
        <div className="head">
          <div>
            <h2 id="rw-h">{in14.length} tenders worth bidding close in the next two weeks</h2>
            <p>{rushed ? `${rushed} of them ${rushed === 1 ? 'leaves' : 'leave'} less than ${min} days to prepare. ` : ''}Every live tender sits at its due date. Amber ones scored high enough to pursue.</p>
          </div>
          <div className="stats">
            <div><span>Pursue pipeline</span><b>{fmtShort(value)}</b></div>
            <div><span>Expected wins</span><b>{fmtShort(expected)}</b></div>
            <div><span>Your win rate</span><b>{model ? pct(model.winRate) : 'No history'}</b></div>
          </div>
        </div>
        <Runway ranked={ranked} minDays={min} today={settings.analysisDate} onOpen={openTender} />
      </section>

      <div className="cols">
        <section className="panel" aria-labelledby="dw-h">
          <div className="ph-row"><h2 className="ph" id="dw-h">Decisions waiting</h2><span className="muted">Tender documents checked against your profile</span>
            <button className="btn sm ghost r" onClick={() => go('decisions')}>Open all</button></div>
          <div className="rowlist">
            {waiting.map((e) => {
              const sub = e.calendar.find((c) => /submission/i.test(c.label));
              return (
                <button key={e.doc.id} onClick={() => openDecision(e.doc.id)}>
                  <span className="t">{e.doc.title ?? e.doc.fileName}</span>
                  <span className="m">{e.doc.authority}{sub ? <>, <span className={dueCls(sub.daysLeft, min)}>{dueText(sub.daysLeft).toLowerCase()}</span></> : null}</span>
                  <span className="r"><span className={`chip v-${cls(e.decision)}`}>{e.decision}</span><span className="small muted">Score {e.score}</span></span>
                </button>
              );
            })}
            {!evals.length && <p className="muted">Add a tender document to get a bid or no-bid recommendation.</p>}
          </div>
        </section>
        <section className="panel" aria-labelledby="cs-h">
          <div className="ph-row"><h2 className="ph" id="cs-h">Closing soon</h2><span className="muted">Pursue and review, by due date</span>
            <button className="btn sm ghost r" onClick={() => go('pipeline')}>Pipeline</button></div>
          <div className="rowlist">
            {soon.slice(0, 6).map((r) => (
              <button key={r.tender.id} onClick={() => openTender(r)}>
                <span className="t">{r.tender.title}</span>
                <span className="m">{fmtShort(r.tender.value)}, {r.tender.state}</span>
                <span className="r"><span className={dueCls(r.daysLeft, min)}>{dueText(r.daysLeft)}</span><span className={`chip plain p-${r.priority}`}>{r.priority}</span></span>
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 18 }} aria-labelledby="im-h">
        <div className="ph-row"><h2 className="ph" id="im-h">What BidPilot is worth to you in a year</h2><span className="muted">Change the inputs to match your team</span></div>
        <div className="impact">
          <div className="grid">
            <label className="f">Tenders screened a month<input type="number" min={1} value={v.tendersPerMonth} onChange={(e) => setV('tendersPerMonth', +e.target.value)} /></label>
            <label className="f">Hours per tender today<input type="number" min={0} step={0.5} value={v.hoursManual} onChange={(e) => setV('hoursManual', +e.target.value)} /></label>
            <label className="f">Hours with BidPilot<input type="number" min={0} step={0.5} value={v.hoursWithTool} onChange={(e) => setV('hoursWithTool', +e.target.value)} /></label>
            <label className="f">Cost per hour (₹)<input type="number" min={0} step={100} value={v.costPerHour} onChange={(e) => setV('costPerHour', +e.target.value)} /></label>
            <label className="f">Extra bids a year<input type="number" min={0} value={v.extraBidsPerYear} onChange={(e) => setV('extraBidsPerYear', +e.target.value)} /></label>
            <label className="f">Average order (₹)<input type="number" min={0} step={1000000} value={v.avgWinValue} onChange={(e) => setV('avgWinValue', +e.target.value)} /></label>
          </div>
          <div className="out">
            <strong>{fmtShort(timeValue + revenueValue)}</strong>
            <p>{Math.round(hoursSaved).toLocaleString('en-IN')} hours of screening saved ({fmtShort(timeValue)}), plus {fmtShort(revenueValue)} margin from {v.extraBidsPerYear} more bids at your {model ? pct(model.winRate) : '30%'} win rate and {v.marginPct}% margin.</p>
          </div>
        </div>
      </section>
    </>
  );
}

// ================================================================ Pipeline

function TenderCard({ r, checked, min, onOpen }: { r: FitResult; checked: boolean; min: number; onOpen: () => void }) {
  return (
    <button className="card" onClick={onOpen} aria-label={`${r.tender.title}, ${r.priority}, fit ${r.fitScore}`}>
      <span className="top"><span>{r.tender.authority}</span><span>{r.tender.state}</span></span>
      <span className="ttl">{r.tender.title}</span>
      <span className="meta">
        <b>{fmtShort(r.tender.value)}</b>
        <span className={dueCls(r.daysLeft, min)}>{dueText(r.daysLeft)}</span>
        <span className="meter" title="Fit score">Fit <i style={{ ['--w' as string]: `${r.fitScore}%` }} />{r.fitScore}</span>
        <span className="muted">Win {pct(r.winProb)}</span>
        {checked && <span className="chip plain v-Bid">Checked</span>}
      </span>
    </button>
  );
}

export function PipelineView({ ranked, hasDoc, openTender, minDays }: { ranked: FitResult[]; hasDoc: (id: string) => boolean; openTender: (r: FitResult) => void; minDays: number }) {
  const [view, setView] = useState<'board' | 'table'>('board');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('All categories');
  const cats = ['All categories', ...Array.from(new Set(ranked.map((r) => r.tender.category))).sort()];
  const rows = ranked.filter((r) => (cat === 'All categories' || r.tender.category === cat) && (!q || `${r.tender.title} ${r.tender.authority} ${r.tender.category} ${r.tender.state}`.toLowerCase().includes(q.toLowerCase())));
  const COLS: { id: FitResult['priority']; hint: string }[] = [
    { id: 'Pursue', hint: 'Strong fit, time to prepare and good odds' },
    { id: 'Review', hint: 'Worth a look before you commit a team' },
    { id: 'Skip', hint: 'Poor fit, too large for turnover, or closed' },
  ];
  return (
    <>
      <div className="toolbar">
        <input className="input search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tenders, clients or states" aria-label="Search tenders" />
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <div className="seg" role="tablist" aria-label="View" style={{ marginLeft: 'auto' }}>
          <button role="tab" aria-selected={view === 'board'} onClick={() => setView('board')}>Board</button>
          <button role="tab" aria-selected={view === 'table'} onClick={() => setView('table')}>Table</button>
        </div>
      </div>
      {view === 'board' ? (
        <div className="board">
          {COLS.map((c) => {
            const list = rows.filter((r) => r.priority === c.id);
            return (
              <section key={c.id} className={`col ${c.id}`} aria-label={c.id}>
                <header><h2>{c.id}</h2><span className="n">{list.length}</span><span className="v">{fmtShort(list.reduce((s, r) => s + r.tender.value, 0))}</span></header>
                <p className="hint">{c.hint}</p>
                <div className="cards">{list.map((r) => <TenderCard key={r.tender.id} r={r} checked={hasDoc(r.tender.id)} min={minDays} onOpen={() => openTender(r)} />)}</div>
                {!list.length && <p className="hint">Nothing here for this filter.</p>}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="tablewrap">
          <table className="stack">
            <thead><tr><th>Tender</th><th>Priority</th><th className="n">Fit</th><th className="n">Win</th><th className="n">Value</th><th className="n">Due</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.tender.id} className="click" onClick={() => openTender(r)}>
                <td>{r.tender.title}<span className="sub">{r.tender.authority}, {r.tender.state}, {r.tender.category}</span></td>
                <td><span className={`chip plain p-${r.priority}`}>{r.priority}</span></td>
                <td className="n">{r.fitScore}</td><td className="n">{pct(r.winProb)}</td><td className="n">{fmtShort(r.tender.value)}</td>
                <td className="n"><span className={dueCls(r.daysLeft, minDays)}>{dueText(r.daysLeft)}</span><span className="sub">{fmtDate(r.tender.dueDate)}</span></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

const MAX_PTS = [35, 10, 15, 10, 30];
export function Drawer({ r, docId, onClose, openDecision, pick, priceFor }: {
  r: FitResult; docId?: string; onClose: () => void; openDecision: (id: string) => void; pick: () => void; priceFor: (key: string) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const on = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [onClose]);
  const t = r.tender;
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="dr-h">
        <div className="dh">
          <div>
            <span className={`chip plain p-${r.priority}`}>{r.priority}</span>
            <h2 id="dr-h">{t.title}</h2>
            <div className="small muted" style={{ marginTop: 4 }}>{t.authority}, {t.state}</div>
          </div>
          <button ref={closeRef} className="btn ghost sm x" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="db">
          <div className="kv">
            <div><span>Tender value</span><b>{fmtShort(t.value)}</b></div>
            <div><span>Bid due</span><b>{fmtDate(t.dueDate)}</b><span>{dueText(r.daysLeft)}</span></div>
            <div><span>Fit score</span><b>{r.fitScore} of 100</b></div>
            <div><span>Win chance</span><b>{pct(r.winProb)}</b><span>at the best price point</span></div>
            <div><span>Expected value</span><b>{fmtShort(r.expectedValue)}</b><span>value × win chance</span></div>
            <div><span>Category</span><b style={{ fontSize: 14.5 }}>{t.category}</b></div>
          </div>
          <h3 style={{ fontSize: 15 }}>How the fit score adds up</h3>
          <ul className="why">{r.reasons.map((x, i) => <li key={x.label}><b>{x.effect}/{MAX_PTS[i] ?? '?'}</b><span>{x.label}</span></li>)}</ul>
          {!docId && <p className="small muted" style={{ marginTop: 16 }}>Add the NIT or RFP for this tender to check its eligibility criteria and contract clauses against your profile.</p>}
        </div>
        <div className="df">
          {docId ? <button className="btn primary" onClick={() => openDecision(docId)}>Open bid decision</button> : <button className="btn primary" onClick={pick}><Icon name="plus" size={16} />Add tender document</button>}
          {r.priority !== 'Skip' && <button className="btn" onClick={() => priceFor('r' + t.id)}>Price this tender</button>}
        </div>
      </aside>
    </>
  );
}

// ================================================================ Decision room

function ScoreRing({ score }: { score: number }) {
  const r = 46, c = 2 * Math.PI * r;
  return (
    <svg className="ring" width="116" height="116" viewBox="0 0 116 116" role="img" aria-label={`Bid score ${score} of 100`}>
      <circle cx="58" cy="58" r={r} fill="none" stroke="var(--sunk)" strokeWidth="9" />
      <circle cx="58" cy="58" r={r} fill="none" stroke="var(--vc)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 58 58)" />
      <text x="58" y="62" textAnchor="middle" fontSize="32">{score}</text>
      <text className="lbl" x="58" y="80" textAnchor="middle" fontSize="11.5">bid score</text>
    </svg>
  );
}

type Sub = 'elig' | 'risks' | 'queries' | 'checklist' | 'memo' | 'source';

export function DecisionRoom({ evals, current, select, pick, memo, letter, runAi, aiBusy, hasAi, exportMemo, flash, priceFor }: {
  evals: TenderEvaluation[]; current: TenderEvaluation | null; select: (id: string) => void; pick: () => void; memo?: MemoExtras; letter?: string;
  runAi: (k: 'memo' | 'letter' | 'extract', id: string) => void; aiBusy: string; hasAi: boolean; exportMemo: (id: string, f: 'html' | 'md') => void; flash: (m: string) => void; priceFor: (key: string) => void;
}) {
  const [sub, setSub] = useState<Sub>('elig');
  if (!current) {
    return (<div className="empty"><h2>Check a tender before you commit a team</h2><p>Add the NIT, RFP or tender document as a PDF, Word or text file. BidPilot reads the eligibility criteria and contract clauses and tests them against your company profile.</p>
      <button className="btn primary" onClick={pick}><Icon name="plus" size={16} />Add tender document</button></div>);
  }
  const ev = current, d = ev.doc, id = d.id;
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); flash('Copied'); } catch { flash('The browser blocked copying'); } };
  const high = ev.risks.filter((r) => r.severity === 'High').length;
  const gaps = ev.checks.filter((c) => c.status !== 'Meets').length;
  const tabs: { id: Sub; label: string; c?: string }[] = [
    { id: 'elig', label: 'Eligibility', c: gaps ? `${gaps} open` : `${ev.checks.length} met` },
    { id: 'risks', label: 'Contract risks', c: high ? `${high} high` : String(ev.risks.length) },
    { id: 'queries', label: 'Pre-bid queries', c: String(ev.queries.length) },
    { id: 'checklist', label: 'Checklist', c: `${ev.checklist.filter((c) => c.have).length}/${ev.checklist.length}` },
    { id: 'memo', label: 'Memo' },
    { id: 'source', label: 'Source' },
  ];
  const band = ev.priceBand;
  const bpos = (x: number) => band ? `${((x - band.low * 0.97) / (band.high * 1.03 - band.low * 0.97)) * 100}%` : '0';
  return (
    <div className="room">
      <nav className="queue" aria-label="Checked tenders">
        <div className="qh">Checked tenders</div>
        {evals.map((e) => (
          <button key={e.doc.id} className="qitem" aria-current={e.doc.id === id} onClick={() => { select(e.doc.id); setSub('elig'); }}>
            <span className={`chip v-${cls(e.decision)}`}>{e.decision}</span>
            <div className="ref">{e.doc.ref ?? e.doc.fileName}</div>
            <div className="tt">{e.doc.title ?? e.doc.fileName}</div>
          </button>
        ))}
        <button className="qadd" onClick={pick}>Check another tender</button>
      </nav>

      <div>
        <section className={`verdict vc-${cls(ev.decision)}`} aria-labelledby="vd-h">
          <div>
            <div className="who">{d.authority}, {d.ref}</div>
            <h2 id="vd-h">{VERDICT_TITLE[ev.decision] ?? ev.decision}</h2>
            <p>{ev.headline}{ev.decision !== 'Bid' && ev.reasons[0] && ev.reasons[0] !== ev.headline ? ` ${ev.reasons[0]}` : ''}</p>
            <div className="ttl">{d.title}</div>
          </div>
          <ScoreRing score={ev.score} />
        </section>
        {d.warnings.map((w) => <p key={w} className="warn small">{w}</p>)}

        <div className="facts">
          <div><span>Estimated cost</span><b>{fmtShort(d.estimatedCost)}</b></div>
          <div><span>EMD</span><b>{fmtShort(d.emd)}</b>{d.mseExempt ? <em>MSEs exempt</em> : null}</div>
          {ev.calendar.map((c) => <div key={c.label}><span>{c.label}</span><b className={c.daysLeft >= 0 && c.daysLeft < 7 ? 'bad' : ''}>{c.daysLeft < 0 ? 'Passed' : dueText(c.daysLeft)}</b><em>{fmtDate(c.date)}</em></div>)}
          <div><span>Delay penalty</span><b className={d.ldCapPct === null ? 'bad' : ''}>{d.ldPctPerWeek !== undefined ? `${d.ldPctPerWeek}% a week` : 'Not stated'}</b><em>{d.ldPctPerWeek !== undefined ? (d.ldCapPct === null ? 'no cap' : `capped at ${d.ldCapPct}%`) : ''}</em></div>
          <div><span>Payment</span><b>{d.paymentDays !== undefined ? `${d.paymentDays} days` : 'Not stated'}</b></div>
          <div><span>Performance security</span><b>{d.pbgPct !== undefined ? `${d.pbgPct}%` : 'Not stated'}</b></div>
        </div>

        <div className="seg" role="tablist" aria-label="Tender detail">
          {tabs.map((t) => <button key={t.id} role="tab" aria-selected={sub === t.id} onClick={() => setSub(t.id)}>{t.label}{t.c ? <span className="c">{t.c}</span> : null}</button>)}
        </div>
        <div className="tabpanel" role="tabpanel">
          {sub === 'elig' && ev.checks.map((c) => (
            <div className="crit" key={c.criterion.id}>
              <div className="tx">{c.criterion.text}{c.criterion.similarWork ? <div className="small muted" style={{ fontWeight: 400, marginTop: 3 }}>Similar work means: {c.criterion.similarWork}</div> : null}</div>
              <div className="st"><span className={`chip s-${cls(c.status)}`}>{c.status}</span>{!c.mandatory && <div className="small muted">For information</div>}</div>
              <div className="ev"><div><span>Required</span>{c.required}</div><div><span>Your evidence</span>{c.evidence}</div></div>
            </div>
          ))}
          {sub === 'risks' && ev.risks.map((r) => (
            <div className="risk" key={r.id}>
              <div><span className={`chip s-${r.severity}`}>{r.severity}</span></div>
              <div><b>{r.area}.</b> {r.finding}</div>
              <div className="ask">{r.ask}</div>
            </div>
          ))}
          {sub === 'risks' && !ev.risks.length && <p className="muted">No risky clauses found.</p>}
          {sub === 'queries' && (
            <>
              {ev.queries.length ? <ol className="q">{ev.queries.map((q) => <li key={q}>{q}</li>)}</ol> : <p className="muted">No clarifications needed before bidding.</p>}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn sm" onClick={() => copy(ev.queries.map((q, i) => `${i + 1}. ${q}`).join('\n'))}>Copy queries</button>
                <button className="btn sm ink" disabled={!!aiBusy} onClick={() => runAi('letter', id)}>{aiBusy === 'letter' + id ? 'Drafting letter…' : hasAi ? 'Draft pre-bid letter with AI' : 'Set up AI to draft the letter'}</button>
              </div>
              {letter && <><div className="letter" style={{ marginTop: 12 }}>{letter}</div><button className="btn sm" style={{ marginTop: 8 }} onClick={() => copy(letter)}>Copy letter</button></>}
            </>
          )}
          {sub === 'checklist' && (
            <ul className="check">{ev.checklist.map((c) => (
              <li key={c.item}><span className={`box ${c.have ? 'y' : c.have === false ? 'n' : 'o'}`} aria-hidden="true">{c.have ? '✓' : ''}</span><span>{c.item}</span><span className="s">{c.have ? 'Ready' : c.have === false ? 'Missing' : 'To obtain'}</span></li>
            ))}</ul>
          )}
          {sub === 'memo' && (memo ? (
            <>
              <p style={{ marginTop: 0 }}>{memo.summary}</p>
              <div className="memo3">
                <div><h3>Why we can win</h3><ul>{memo.winThemes.map((x) => <li key={x}>{x}</li>)}</ul></div>
                <div><h3>Risks and mitigation</h3><ul>{memo.risks.map((x) => <li key={x}>{x}</li>)}</ul></div>
                <div><h3>Next steps</h3><ul>{memo.actions.map((x) => <li key={x}>{x}</li>)}</ul></div>
              </div>
              <p className="small muted">Drafted by {memo.model}. The exported memo includes it.</p>
            </>
          ) : <p className="muted" style={{ margin: 0 }}>Write a one-page recommendation for the managing director from this analysis. Use the button on the right.</p>)}
          {sub === 'source' && <><p className="small muted" style={{ marginTop: 0 }}>{d.fileName}, read by {d.method}</p><div className="rawtext">{d.text}</div></>}
        </div>
      </div>

      <aside className="rail" aria-label="Score and actions">
        <section className="panel">
          <h2 className="ph">Why {ev.score}</h2>
          <div className="parts">
            {ev.parts.map((p) => (
              <div key={p.label}><span>{p.label}</span><span className="n">{p.score}</span>
                <span className="bar"><i style={{ width: `${p.score}%`, background: p.score < 40 ? 'var(--nobid)' : p.score < 70 ? 'var(--cond)' : undefined }} /></span>
                <span className="note">{p.note}, weight {p.weight}</span></div>
            ))}
          </div>
        </section>
        {band && (
          <section className="panel">
            <h2 className="ph">Price to win</h2>
            <div className="big">{fmtShort(band.target)}</div>
            <div className="small muted">{Math.round(band.ratio * 1000) / 10}% of the estimate, {pct(ev.winProb ?? 0)} win chance</div>
            <div className="band" aria-hidden="true"><div className="trk" /><div className="rng" style={{ left: bpos(band.low), right: `calc(100% - ${bpos(band.high)})` }} /><div className="tgt" style={{ left: bpos(band.target) }} /></div>
            <div className="bandlbl"><span>{fmtShort(band.low)}</span><span>{fmtShort(band.high)}</span></div>
            <button className="btn sm" style={{ marginTop: 12 }} onClick={() => priceFor('d' + id)}>Open price simulator</button>
          </section>
        )}
        <section className="panel stackbtn">
          <button className="btn primary" disabled={!!aiBusy} onClick={() => { runAi('memo', id); setSub('memo'); }}>{aiBusy === 'memo' + id ? 'Writing memo…' : hasAi ? (memo ? 'Rewrite memo with AI' : 'Write memo with AI') : 'Set up AI for memos'}</button>
          <button className="btn" onClick={() => exportMemo(id, 'html')}>Export memo for print or PDF</button>
          <button className="btn" onClick={() => exportMemo(id, 'md')}>Export memo as Markdown</button>
          <button className="btn ghost" disabled={!!aiBusy} onClick={() => runAi('extract', id)}>{aiBusy === 'extract' + id ? 'Re-reading…' : 'Re-read tender with AI'}</button>
        </section>
      </aside>
    </div>
  );
}

// ================================================================ Pricing

function Curve({ points, cost, mark }: { points: { ratio: number; winProb: number; expectedMargin: number }[]; cost: number; mark: number }) {
  const [ref, w] = useWidth<SVGSVGElement>(640);
  const h = 280, L = 44, R = 64, T = 16, B = 32;
  const xs = (r: number) => L + ((r - points[0].ratio) / (points[points.length - 1].ratio - points[0].ratio)) * (w - L - R);
  const ys = (p: number) => T + (1 - p) * (h - T - B);
  const maxM = Math.max(...points.map((p) => p.expectedMargin), 1);
  const ym = (m: number) => T + (1 - Math.max(0, m) / maxM) * (h - T - B);
  const path = (f: (p: (typeof points)[number]) => number) => points.map((p, i) => `${i ? 'L' : 'M'}${xs(p.ratio).toFixed(1)},${f(p).toFixed(1)}`).join('');
  const best = points.reduce((a, b) => (b.expectedMargin > a.expectedMargin ? b : a));
  return (
    <svg ref={ref} className="chart-host" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Win chance and expected margin against quoted price">
      {[0, 0.25, 0.5, 0.75, 1].map((p) => <g key={p}><line x1={L} x2={w - R} y1={ys(p)} y2={ys(p)} stroke="var(--line)" /><text x={L - 8} y={ys(p) + 4} textAnchor="end">{Math.round(p * 100)}%</text></g>)}
      {[0.8, 0.85, 0.9, 0.95, 1.0, 1.05].map((r) => <text key={r} x={xs(r)} y={h - 10} textAnchor="middle">{Math.round(r * 100)}%</text>)}
      <rect x={xs(points[0].ratio)} y={T} width={Math.max(0, xs(cost) - xs(points[0].ratio))} height={h - T - B} fill="var(--nobidbg)" opacity=".7" />
      <text x={xs(cost) - 6} y={T + 14} textAnchor="end">below cost</text>
      <path d={path((p) => ys(p.winProb))} fill="none" stroke="var(--ink)" strokeWidth="2.5" />
      <path d={path((p) => ym(p.expectedMargin))} fill="none" stroke="var(--amber)" strokeWidth="3" />
      <circle cx={xs(best.ratio)} cy={ym(best.expectedMargin)} r="6" fill="var(--amber)" stroke="var(--surface)" strokeWidth="2" />
      <text x={xs(best.ratio)} y={ym(best.expectedMargin) - 12} textAnchor="middle" style={{ fill: 'var(--ink)', fontWeight: 600 }}>best margin</text>
      <line x1={xs(mark)} x2={xs(mark)} y1={T} y2={h - B} stroke="var(--ink)" strokeDasharray="3 4" />
      <text x={w - R + 6} y={ys(points[points.length - 1].winProb) + 4}>win chance</text>
      <text x={w - R + 6} y={ym(points[points.length - 1].expectedMargin) + 4} style={{ fill: 'var(--amberdeep)' }}>margin</text>
    </svg>
  );
}

export function PricingView({ model, bids, ranked, evals, profile, settings, setSettings, initialKey }: {
  model: WinModel | null; bids: PastBid[]; ranked: FitResult[]; evals: TenderEvaluation[]; profile: CompanyProfile; settings: Settings; setSettings: (s: Settings) => void; initialKey: string | null;
}) {
  const options = useMemo(() => [
    ...evals.filter((e) => e.doc.estimatedCost).map((e) => ({ key: 'd' + e.doc.id, label: `${e.doc.ref ?? e.doc.fileName} (checked document)`, title: `${e.doc.title ?? ''} ${e.doc.criteria.find((c) => c.similarWork)?.similarWork ?? ''}`, authority: e.doc.authority ?? '', value: e.doc.estimatedCost! })),
    ...ranked.filter((r) => r.priority !== 'Skip').map((r) => ({ key: 'r' + r.tender.id, label: r.tender.title.slice(0, 70), title: `${r.tender.category} ${r.tender.title}`, authority: r.tender.authority, value: r.tender.value })),
  ], [evals, ranked]);
  const [sel, setSel] = useState(initialKey ?? options[0]?.key ?? '');
  const [quote, setQuote] = useState<number | null>(null);
  useEffect(() => { if (initialKey) { setSel(initialKey); setQuote(null); } }, [initialKey]);
  if (!model) return <div className="empty"><h2>Add your bid history to price for wins</h2><p>Upload a CSV or Excel file of past bids with category, client type, tender value, competitors, your quote and L1 as a share of the estimate, and the result. BidPilot trains its model on it in your browser.</p></div>;
  const o = options.find((x) => x.key === sel) ?? options[0];
  const cat = o ? nearestCategory(model, o.title) : null;
  const x = o ? { category: cat ?? o.title, clientType: clientTypeOf(o.authority), value: o.value, competitors: expectedCompetitors(model, cat) } : null;
  const ptw = x ? priceToWin(model, x, profile, settings.costRatio) : null;
  const q = quote ?? ptw?.best.ratio ?? 0.95;
  const at = ptw?.curve.reduce((a, b) => (Math.abs(b.ratio - q) < Math.abs(a.ratio - q) ? b : a));
  const dr = drivers(model);
  const maxE = Math.max(...dr.map((d) => Math.abs(d.effect)), 0.01);
  const cats = Object.entries(model.categoryStats).sort((a, b) => b[1].bids - a[1].bids);
  return (
    <>
      {o && ptw && at ? (
        <section className="panel" aria-labelledby="sim-h">
          <div className="ph-row"><h2 className="ph" id="sim-h">Price simulator</h2><span className="muted">Drag your quote and watch the win chance and expected margin move</span></div>
          <div className="grid" style={{ gridTemplateColumns: 'minmax(0,2fr) minmax(0,1fr) minmax(0,1.4fr)', marginBottom: 14 }}>
            <label className="f">Tender<select value={o.key} onChange={(e) => { setSel(e.target.value); setQuote(null); }}>{options.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
            <label className="f">Our cost, % of estimate<input type="number" min={50} max={100} value={Math.round(settings.costRatio * 100)} onChange={(e) => setSettings({ ...settings, costRatio: +e.target.value / 100 })} /></label>
            <label className="f">Our quote: {Math.round(q * 1000) / 10}% of estimate<input type="range" min={0.8} max={1.05} step={0.005} value={q} onChange={(e) => setQuote(+e.target.value)} /></label>
          </div>
          <div className="sim">
            <Curve points={ptw.curve} cost={settings.costRatio} mark={q} />
            <div className="readout">
              <div><span>Your quote</span><b>{fmtShort(q * o.value)}</b><em>{Math.round(q * 1000) / 10}% of {fmtShort(o.value)}</em></div>
              <div><span>Win chance at this price</span><b>{pct(at.winProb)}</b><em>{x!.competitors} likely competitors, {x!.clientType} client</em></div>
              <div><span>Expected margin</span><b>{fmtShort(at.expectedMargin)}</b><em>win chance × (price − cost)</em></div>
              <div><span>Best price point</span><b className="ok">{Math.round(ptw.best.ratio * 1000) / 10}%</b><em>{pct(ptw.best.winProb)} win, {fmtShort(ptw.best.expectedMargin)} expected margin</em></div>
            </div>
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>Model trained on {model.trainedOn} bids ({pct(model.winRate)} won). It predicts correctly {pct(model.accuracy)} of the time on bids it has not seen, against {pct(model.baseline)} for always guessing the commonest result. History matched: {cat ?? 'no close category, so all bids'}.</p>
        </section>
      ) : <p className="muted">No tender with a known value to simulate.</p>}

      <div className="cols">
        <section className="panel" aria-labelledby="dr-h2">
          <h2 className="ph" id="dr-h2">What moves your win rate</h2>
          <p className="small muted" style={{ margin: '0 0 10px' }}>Bars to the right raise the odds of winning, bars to the left lower them.</p>
          <div className="drivers">
            {dr.map((d) => {
              const wpct = (Math.abs(d.effect) / maxE) * 50;
              return <div key={d.feature}><span>{d.feature}</span><span className="dbar"><i style={{ left: d.effect >= 0 ? '50%' : `${50 - wpct}%`, width: `${wpct}%`, background: d.effect >= 0 ? 'var(--bid)' : 'var(--nobid)' }} /></span></div>;
            })}
          </div>
          <ul className="small" style={{ paddingLeft: 18, marginBottom: 0 }}>{dr.slice(0, 4).map((d) => <li key={d.feature}>{d.text}</li>)}</ul>
        </section>
        <section className="panel" aria-labelledby="hc-h">
          <h2 className="ph" id="hc-h">Your record by category</h2>
          <table className="stack">
            <thead><tr><th>Category</th><th className="n">Bids</th><th className="n">Won</th><th className="n">Median L1</th></tr></thead>
            <tbody>{cats.map(([c, s]) => <tr key={c}><td>{c}</td><td className="n">{s.bids}</td><td className="n">{s.wins} ({pct(s.wins / s.bids)})</td><td className="n">{Math.round(s.medianL1 * 1000) / 10}%</td></tr>)}</tbody>
          </table>
          <p className="small muted" style={{ marginBottom: 0 }}>{bids.length} bids from {fmtDate(bids[0]?.date ?? '')} to {fmtDate(bids[bids.length - 1]?.date ?? '')}. L1 is the lowest bid as a share of the estimate.</p>
        </section>
      </div>
    </>
  );
}

// ================================================================ Company

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);

export function CompanyView({ profile, setProfile, flash }: { profile: CompanyProfile | null; setProfile: (p: CompanyProfile) => void; flash: (m: string) => void }) {
  const p: CompanyProfile = profile ?? {
    name: 'My company', turnover: [{ fy: '2023-24', amount: 0 }, { fy: '2024-25', amount: 0 }, { fy: '2025-26', amount: 0 }], netWorth: 0, msme: false, startup: false,
    localContentPct: 50, certifications: [], oemAuthorizations: [], states: [], capabilities: [], maxPaymentDays: 60, maxPbgPct: 5, targetMarginPct: 10, experience: [],
  };
  const set = (patch: Partial<CompanyProfile>) => setProfile({ ...p, ...patch });
  const setExp = (i: number, patch: Partial<Experience>) => set({ experience: p.experience.map((e, k) => (k === i ? { ...e, ...patch } : e)) });
  const copyJson = async () => { try { await navigator.clipboard.writeText(JSON.stringify(p, null, 2)); flash('Profile copied as JSON'); } catch { flash('The browser blocked copying'); } };
  return (
    <>
      <p className="muted" style={{ marginTop: 0, maxWidth: '70ch' }}>Change a figure and every tender check updates at once. {p.note ?? ''} To reuse the profile, copy it as JSON and drop the file in next time.</p>
      <section className="panel">
        <h2 className="ph" style={{ marginBottom: 12 }}>Financials and limits</h2>
        <div className="grid">
          <label className="f">Company name<input type="text" value={p.name} onChange={(e) => set({ name: e.target.value })} /></label>
          {p.turnover.map((t, i) => (
            <label className="f" key={i}>Turnover FY {t.fy} (₹)<input type="number" value={t.amount} onChange={(e) => set({ turnover: p.turnover.map((x, k) => (k === i ? { ...x, amount: +e.target.value } : x)) })} /></label>
          ))}
          <label className="f">Net worth (₹)<input type="number" value={p.netWorth} onChange={(e) => set({ netWorth: +e.target.value })} /></label>
          <label className="f">Local content %<input type="number" min={0} max={100} value={p.localContentPct} onChange={(e) => set({ localContentPct: +e.target.value })} /></label>
          <label className="f">Longest payment term we accept (days)<input type="number" value={p.maxPaymentDays} onChange={(e) => set({ maxPaymentDays: +e.target.value })} /></label>
          <label className="f">Highest performance security we accept (%)<input type="number" value={p.maxPbgPct} onChange={(e) => set({ maxPbgPct: +e.target.value })} /></label>
          <label className="f">Registered as MSE (Udyam)<select value={p.msme ? 'yes' : 'no'} onChange={(e) => set({ msme: e.target.value === 'yes' })}><option value="no">No</option><option value="yes">Yes</option></select></label>
        </div>
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="ph" style={{ marginBottom: 12 }}>Capabilities and credentials</h2>
        <div className="grid">
          <label className="f">Capabilities, comma separated<textarea value={p.capabilities.join(', ')} onChange={(e) => set({ capabilities: list(e.target.value) })} /></label>
          <label className="f">Certifications<textarea value={p.certifications.join(', ')} onChange={(e) => set({ certifications: list(e.target.value) })} /></label>
          <label className="f">Manufacturer authorisations<textarea value={p.oemAuthorizations.join(', ')} onChange={(e) => set({ oemAuthorizations: list(e.target.value) })} /></label>
          <label className="f">States you work in<textarea value={p.states.join(', ')} onChange={(e) => set({ states: list(e.target.value) })} /></label>
        </div>
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="ph-row"><h2 className="ph">Completed projects</h2><span className="muted">{p.experience.length} projects. Tags decide the similar-work test, e.g. telecom tower, EV charger, solar EPC.</span></div>
        <div style={{ overflowX: 'auto' }}><table>
          <thead><tr><th>Project</th><th>Value (₹)</th><th>Year</th><th>Work type tags</th><th></th></tr></thead>
          <tbody>{p.experience.map((e, i) => (
            <tr key={i}>
              <td><input className="input" type="text" value={e.title} onChange={(x) => setExp(i, { title: x.target.value })} style={{ width: '100%' }} aria-label="Project title" /></td>
              <td><input className="input" type="number" value={e.value} onChange={(x) => setExp(i, { value: +x.target.value })} style={{ width: 140 }} aria-label="Value" /></td>
              <td><input className="input" type="number" value={e.year} onChange={(x) => setExp(i, { year: +x.target.value })} style={{ width: 90 }} aria-label="Year" /></td>
              <td><input className="input" type="text" value={e.tags.join(', ')} onChange={(x) => setExp(i, { tags: list(x.target.value) })} style={{ width: '100%' }} aria-label="Tags" /></td>
              <td><button className="btn sm ghost" onClick={() => set({ experience: p.experience.filter((_, k) => k !== i) })} aria-label={`Remove ${e.title}`}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button className="btn ink" onClick={() => set({ experience: [...p.experience, { title: 'New project', value: 0, year: new Date().getFullYear(), tags: [] }] })}>Add project</button>
          <button className="btn" onClick={copyJson}>Copy profile as JSON</button>
        </div>
      </section>
    </>
  );
}

// ================================================================ Ask

export function AskView({ llm, checked, ranked, model, evals, profile, goSettings }: {
  llm: LLM | null; checked: boolean; ranked: FitResult[]; model: WinModel | null; evals: TenderEvaluation[]; profile: CompanyProfile; goSettings: () => void;
}) {
  const [turns, setTurns] = useState<{ role: 'user' | 'assistant'; content: string }[]>([]);
  const [q, setQ] = useState('');
  const [pending, setPending] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const context = [pipelineFacts(ranked, model), ...evals.map((e) => evalFacts(e, profile))].join('\n\n');
  const send = async (question: string) => {
    if (!llm || !question.trim() || busy) return;
    setBusy(true); setErr(''); setQ('');
    const hist = [...turns, { role: 'user' as const, content: question }];
    setTurns(hist);
    try { const a = await ask(question, context, turns, llm, (t) => setPending(t)); setTurns([...hist, { role: 'assistant', content: a }]); }
    catch (e) { setErr((e as Error).message); } finally { setPending(''); setBusy(false); }
  };
  if (!checked) return <p className="muted">Looking for an AI model…</p>;
  if (!llm) return (<div className="empty"><h2>Connect a model to ask questions</h2><p>Scores, checks and the win model all work without AI. For memos, letters and questions, open BidPilot on claude.ai, run it with the server proxy, or add an API key or a local Ollama endpoint in Settings.</p><button className="btn ink" onClick={goSettings}>Open settings</button></div>);
  return (
    <>
      {!turns.length && <p className="muted" style={{ marginTop: 0 }}>Using {llm.label}. Try one of these:</p>}
      {!turns.length && <div className="suggest">{['Which three tenders should we bid this month, and why?', 'What would make the EV charger tender acceptable?', 'Who could we partner with for the solar and battery tender?', 'Where are we losing bids, by our history?'].map((s) => <button key={s} className="btn sm" onClick={() => send(s)} disabled={busy}>{s}</button>)}</div>}
      <div className="chat" aria-live="polite">{turns.map((t, i) => <div key={i} className={`msg ${t.role}`}>{t.content}</div>)}{busy && <div className="msg assistant">{pending || 'Thinking…'}</div>}</div>
      {err && <div className="err">{err}</div>}
      <form className="ask" onSubmit={(e) => { e.preventDefault(); send(q); }}><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about tenders, risks or pricing" aria-label="Question" /><button className="btn ink" disabled={busy || !q.trim()}>Ask</button></form>
    </>
  );
}

// ================================================================ Settings

export function SettingsView({ settings, setSettings, aiCfg, setAiCfg, llm, checked }: {
  settings: Settings; setSettings: (s: Settings) => void; aiCfg: AiConfig; setAiCfg: (c: AiConfig) => void; llm: LLM | null; checked: boolean;
}) {
  const [draft, setDraft] = useState<AiConfig>(aiCfg);
  const w = settings.weights;
  const names: Record<string, string> = { eligibility: 'Eligibility', fit: 'Strategic fit', commercial: 'Commercial terms', risk: 'Contract risk', win: 'Win chance' };
  return (
    <>
      <section className="panel">
        <div className="ph-row"><h2 className="ph">Bid score weights</h2><span className="muted">How much each part counts toward the score out of 100</span></div>
        <div className="grid">
          {(Object.keys(w) as (keyof Settings['weights'])[]).map((k) => (
            <label className="f" key={k}>{names[k] ?? k}: {w[k]}<input type="range" min={0} max={50} step={5} value={w[k]} onChange={(e) => setSettings({ ...settings, weights: { ...w, [k]: +e.target.value } })} /></label>
          ))}
        </div>
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <h2 className="ph" style={{ marginBottom: 12 }}>Thresholds</h2>
        <div className="grid">
          <label className="f">Analysis date<input type="date" value={settings.analysisDate} onChange={(e) => setSettings({ ...settings, analysisDate: e.target.value })} /></label>
          <label className="f">Fewest days needed to prepare a bid<input type="number" min={1} value={settings.minDaysToPrepare} onChange={(e) => setSettings({ ...settings, minDaysToPrepare: +e.target.value })} /></label>
          <label className="f">Our cost, % of estimate<input type="number" min={50} max={100} value={Math.round(settings.costRatio * 100)} onChange={(e) => setSettings({ ...settings, costRatio: +e.target.value / 100 })} /></label>
        </div>
        <p className="small muted" style={{ marginBottom: 0 }}>Decision rule: any mandatory gap means No-bid, or a consortium if the tender allows one. Otherwise a score of 70 or more with no high-risk clause means Bid. A score of 50 to 69, or any high-risk clause, means Bid with conditions. Below 50 means No-bid.</p>
      </section>
      <section className="panel" style={{ marginTop: 16 }}>
        <div className="ph-row"><h2 className="ph">AI model</h2><span className="muted">{!checked ? 'Checking…' : llm ? `Using ${llm.label}` : 'Not connected. Scores, checks and the win model still work.'}</span></div>
        <div className="grid">
          <label className="f">Provider<select value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value as AiConfig['mode'] })}>
            <option value="auto">Automatic (claude.ai or server proxy)</option><option value="anthropic">Anthropic API key</option><option value="openai">OpenAI-compatible (OpenAI, Azure, Ollama)</option><option value="off">Off</option></select></label>
          {draft.mode === 'anthropic' && <><label className="f">API key<input type="password" value={draft.anthropicKey ?? ''} onChange={(e) => setDraft({ ...draft, anthropicKey: e.target.value })} autoComplete="off" /></label>
            <label className="f">Model<input type="text" value={draft.anthropicModel ?? 'claude-sonnet-5-5'} onChange={(e) => setDraft({ ...draft, anthropicModel: e.target.value })} /></label></>}
          {draft.mode === 'openai' && <><label className="f">Base URL<input type="url" value={draft.baseUrl ?? ''} placeholder="http://localhost:11434/v1" onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} /></label>
            <label className="f">API key<input type="password" value={draft.apiKey ?? ''} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} autoComplete="off" /></label>
            <label className="f">Model<input type="text" value={draft.model ?? ''} placeholder="llama3.1" onChange={(e) => setDraft({ ...draft, model: e.target.value })} /></label></>}
        </div>
        <p className="small muted">Keys stay in this tab's session storage and go only to the provider you choose.</p>
        <button className="btn ink" onClick={() => setAiCfg(draft)}>Save AI settings</button>
      </section>
    </>
  );
}
