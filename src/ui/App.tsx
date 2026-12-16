import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SETTINGS, evaluateTender, extractTender, gridToOpenTenders, gridToPastBids, localToday, memoHtml, memoMarkdown,
  parseFile, parseProfile, pipelineWorkbook, rankTenders, SUPPORTED, trainWinModel,
} from '../engine';
import type { CompanyProfile, FitResult, MemoExtras, OpenTender, PastBid, Settings, TenderDoc } from '../engine';
import type { LLM } from '../ai/llm';
import { bidMemo, extractTenderAI, preBidLetter } from '../ai/tasks';
import { fetchSample, loadAiConfig, loadParsers, loadXlsx, resolveLLM, SAMPLE_FILES, saveFile, storeAiConfig, type AiConfig } from './runtime';
import { AskView, CompanyView, DecisionRoom, Drawer, Icon, PipelineView, PricingView, SettingsView, TodayView } from './views';

export type Tab = 'today' | 'pipeline' | 'decisions' | 'pricing' | 'company' | 'ask' | 'settings';
const NAV: { id: Tab; label: string; title: string }[] = [
  { id: 'today', label: 'Today', title: 'Today' },
  { id: 'pipeline', label: 'Pipeline', title: 'Pipeline' },
  { id: 'decisions', label: 'Bid decisions', title: 'Bid decisions' },
  { id: 'pricing', label: 'Pricing', title: 'Price to win' },
  { id: 'company', label: 'Company', title: 'Company profile' },
  { id: 'ask', label: 'Ask BidPilot', title: 'Ask BidPilot' },
];
const ALIAS: Record<string, Tab> = { tender: 'decisions', win: 'pricing' };
const fromHash = (): Tab | null => {
  const h = location.hash.slice(1);
  if (ALIAS[h]) return ALIAS[h];
  return [...NAV.map((n) => n.id), 'settings'].includes(h as Tab) ? (h as Tab) : null;
};

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem('bp.settings') || 'null');
    if (s) return { ...DEFAULT_SETTINGS, ...s, weights: { ...DEFAULT_SETTINGS.weights, ...s.weights }, value: { ...DEFAULT_SETTINGS.value, ...s.value }, analysisDate: localToday() };
  } catch { /* storage unavailable */ }
  return { ...DEFAULT_SETTINGS };
}

export default function App() {
  const [profile, setProfile] = useState<CompanyProfile | null>(null);
  const [open, setOpen] = useState<OpenTender[]>([]);
  const [bids, setBids] = useState<PastBid[]>([]);
  const [docs, setDocs] = useState<TenderDoc[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [tab, setTab] = useState<Tab>(() => fromHash() ?? 'today');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [isSample, setIsSample] = useState(false);
  const [aiCfg, setAiCfg] = useState<AiConfig>(loadAiConfig);
  const [llm, setLlm] = useState<LLM | null>(null);
  const [llmChecked, setLlmChecked] = useState(false);
  const [memos, setMemos] = useState<Record<string, MemoExtras>>({});
  const [letters, setLetters] = useState<Record<string, string>>({});
  const [aiBusy, setAiBusy] = useState<string>('');
  const [drag, setDrag] = useState(false);
  const [drawer, setDrawer] = useState<FitResult | null>(null);
  const [priceKey, setPriceKey] = useState<string | null>(null);

  const model = useMemo(() => (profile && bids.length ? trainWinModel(bids, profile) : null), [bids, profile]);
  const ranked = useMemo(() => (profile ? rankTenders(open, profile, model, settings) : []), [open, profile, model, settings]);
  const evals = useMemo(() => (profile ? docs.map((d) => evaluateTender(d, profile, settings, model)) : []), [docs, profile, settings, model]);
  const current = evals.find((e) => e.doc.id === selected) ?? evals[0] ?? null;

  useEffect(() => { try { localStorage.setItem('bp.settings', JSON.stringify({ ...settings, analysisDate: undefined })); } catch { /* ignore */ } }, [settings]);
  useEffect(() => {
    const on = () => { const t = fromHash(); if (t) setTab(t); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    let live = true;
    setLlmChecked(false);
    resolveLLM(aiCfg).then((l) => { if (live) { setLlm(l); setLlmChecked(true); } });
    storeAiConfig(aiCfg);
    return () => { live = false; };
  }, [aiCfg]);
  const go = (t: Tab) => { setTab(t); setDrawer(null); try { history.replaceState(null, '', '#' + t); } catch { location.hash = t; } window.scrollTo({ top: 0 }); };
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(''), 2600); };

  const ingest = useCallback(async (files: { name: string; data: () => Promise<ArrayBuffer> }[], replace: boolean, sample = false) => {
    setBusy(true); setError(''); setLog([]);
    const notes: string[] = [];
    try {
      const deps = await loadParsers();
      const newDocs: TenderDoc[] = [];
      let newOpen: OpenTender[] | null = null;
      let newBids: PastBid[] | null = null;
      let newProfile: CompanyProfile | null = null;
      for (const f of files) {
        const ext = (f.name.split('.').pop() || '').toLowerCase();
        try {
          if (ext === 'json') { newProfile = parseProfile(new TextDecoder().decode(await f.data())); notes.push(`${f.name}: company profile`); continue; }
          if (!SUPPORTED.includes(ext)) throw new Error(`.${ext} files are not supported`);
          const raw = await parseFile(f.name.split('/').pop()!, await f.data(), deps);
          if (['csv', 'xlsx', 'xls', 'xlsm'].includes(ext)) {
            const grid = raw.tables[0];
            const b = grid ? gridToPastBids(grid) : [];
            const o = grid && !b.length ? gridToOpenTenders(grid) : [];
            if (b.length) { newBids = b; notes.push(`${f.name}: ${b.length} past bids`); continue; }
            if (o.length) { newOpen = o; notes.push(`${f.name}: ${o.length} open tenders`); continue; }
            throw new Error('no tender list or bid history columns found');
          }
          const d = extractTender(raw);
          newDocs.push(d);
          notes.push(`${f.name}: tender document with ${d.criteria.length} criteria`);
        } catch (e) { notes.push(`${f.name} was skipped: ${(e as Error).message}`); }
      }
      if (newProfile) setProfile(newProfile);
      if (newOpen) setOpen(newOpen);
      if (newBids) setBids(newBids);
      if (newDocs.length) { setDocs((d) => (replace ? newDocs : [...d, ...newDocs])); setSelected(newDocs[0].id); }
      setIsSample(sample);
      setMemos({}); setLetters({});
      setLog(notes);
      if (!sample) flash(`${files.length} file${files.length > 1 ? 's' : ''} added`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }, []);

  const loadSample = useCallback(() => ingest(SAMPLE_FILES.map((n) => ({ name: n, data: () => fetchSample(n) })), true, true), [ingest]);
  useEffect(() => { loadSample(); }, [loadSample]);

  const pick = () => {
    const i = document.createElement('input');
    i.type = 'file'; i.multiple = true; i.accept = [...SUPPORTED, 'json'].map((s) => '.' + s).join(',');
    i.onchange = () => i.files && onFiles(i.files);
    i.click();
  };
  const onFiles = (list: FileList) => ingest([...list].map((f) => ({ name: f.name, data: () => f.arrayBuffer() })), false);

  const runAi = async (kind: 'memo' | 'letter' | 'extract', id: string) => {
    if (!llm || !profile) return go('settings');
    const ev = evals.find((e) => e.doc.id === id);
    if (!ev) return;
    setAiBusy(kind + id); setError('');
    try {
      if (kind === 'memo') { const r = await bidMemo(ev, profile, llm); setMemos((m) => ({ ...m, [id]: r })); }
      if (kind === 'letter') { const r = await preBidLetter(ev, profile, llm); setLetters((m) => ({ ...m, [id]: r })); }
      if (kind === 'extract') { const d = await extractTenderAI(ev.doc, llm); setDocs((ds) => ds.map((x) => (x.id === id ? d : x))); flash('Tender re-read with AI'); }
    } catch (e) { setError(`AI could not finish the ${kind === 'extract' ? 're-read' : kind}: ${(e as Error).message}`); } finally { setAiBusy(''); }
  };

  const exportMemo = async (id: string, fmt: 'html' | 'md') => {
    const ev = evals.find((e) => e.doc.id === id);
    if (!ev || !profile) return;
    const body = fmt === 'html' ? memoHtml(ev, profile, memos[id], letters[id]) : memoMarkdown(ev, profile, memos[id], letters[id]);
    const name = `bid-memo-${(ev.doc.ref ?? ev.doc.fileName).replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40)}.${fmt}`;
    flash((await saveFile(name, new Blob([body], { type: fmt === 'html' ? 'text/html' : 'text/markdown' }))) === 'saved' ? 'Memo exported' : 'Download cancelled');
  };
  const exportExcel = async () => {
    const XLSX = await loadXlsx();
    const buf = XLSX.write(pipelineWorkbook(ranked, evals, model, XLSX), { type: 'array', bookType: 'xlsx' });
    flash((await saveFile('bidpilot-pipeline.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))) === 'saved' ? 'Pipeline exported' : 'Download cancelled');
  };

  const docFor = (ref: string) => docs.find((x) => x.ref && (x.ref === ref || ref.includes(x.ref) || x.ref.includes(ref)));
  const openDecision = (docId: string) => { setSelected(docId); go('decisions'); };
  const priceFor = (key: string) => { setPriceKey(key); go('pricing'); };

  const pursue = ranked.filter((r) => r.priority === 'Pursue').length;
  const today = new Date(settings.analysisDate + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  const head: Record<Tab, string> = {
    today, pipeline: `${ranked.length} open tenders, ranked by fit and win chance`, decisions: `${evals.length} tender documents checked against your profile`,
    pricing: model ? `Trained on ${model.trainedOn} of your past bids` : 'Needs a bid history', company: 'Every eligibility check reads from here', ask: llm ? `Answers from your pipeline, win model and checked tenders` : 'Connect a model in Settings', settings: 'Decision rules and AI model',
  };

  return (
    <div className="shell" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (!e.relatedTarget) setDrag(false); }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); onFiles(e.dataTransfer.files); }}>
      <aside className="side" aria-label="BidPilot">
        <div className="logo"><Icon name="logo" size={26} /><span>BidPilot</span></div>
        {profile && <div className="ws"><b>{profile.name}</b><span>{open.length} open tenders, {docs.length} checked, {bids.length} past bids</span></div>}
        <nav className="nav" aria-label="Sections">
          {NAV.map((n) => (
            <button key={n.id} aria-current={tab === n.id ? 'page' : undefined} onClick={() => go(n.id)}>
              <Icon name={n.id} />{n.label}
              {n.id === 'pipeline' && pursue ? <span className="cnt">{pursue}</span> : n.id === 'decisions' && evals.length ? <span className="cnt">{evals.length}</span> : null}
            </button>
          ))}
        </nav>
        <div className="grow" />
        {isSample && (
          <div className="sample">You're viewing sample data for a fictional contractor.
            <br /><button onClick={() => { setDocs([]); setOpen([]); setBids([]); setIsSample(false); go('company'); }}>Start with my own data</button>
          </div>
        )}
        <nav className="nav" aria-label="More">
          <button aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')}><Icon name="settings" />Settings</button>
        </nav>
        <div className="foot">Build {import.meta.env.VITE_BUILD}</div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="in">
            <div>
              <h1>{tab === 'today' ? 'Today' : NAV.find((n) => n.id === tab)?.title ?? 'Settings'}</h1>
              <div className="sub">{head[tab]}</div>
            </div>
            <div className="acts">
              {!isSample && <button className="btn ghost" onClick={loadSample} disabled={busy}>Load sample</button>}
              <button className="btn" onClick={exportExcel} disabled={!profile}><Icon name="download" size={16} />Export pipeline</button>
              <button className="btn primary" onClick={pick} disabled={busy}><Icon name="plus" size={16} />Add tenders</button>
            </div>
          </div>
        </header>
        <main className="content">
          {error && <div className="err" role="alert">{error}</div>}
          {busy && <p className="muted" aria-live="polite">Reading files…</p>}
          {!isSample && log.length > 0 && <div className="notice">{log.map((l) => <span key={l}>{l}</span>)}</div>}

          {tab === 'today' && profile && <TodayView ranked={ranked} evals={evals} model={model} settings={settings} setSettings={setSettings} openTender={setDrawer} openDecision={openDecision} go={go} />}
          {tab === 'pipeline' && profile && <PipelineView ranked={ranked} hasDoc={(id) => !!docFor(id)} openTender={setDrawer} minDays={settings.minDaysToPrepare} />}
          {tab === 'decisions' && profile && <DecisionRoom evals={evals} current={current} select={setSelected} pick={pick} memo={current ? memos[current.doc.id] : undefined}
            letter={current ? letters[current.doc.id] : undefined} runAi={runAi} aiBusy={aiBusy} hasAi={!!llm} exportMemo={exportMemo} flash={flash} priceFor={priceFor} />}
          {tab === 'pricing' && profile && <PricingView model={model} bids={bids} ranked={ranked} evals={evals} profile={profile} settings={settings} setSettings={setSettings} initialKey={priceKey} />}
          {tab === 'company' && <CompanyView profile={profile} setProfile={setProfile} flash={flash} />}
          {tab === 'ask' && profile && <AskView llm={llm} checked={llmChecked} ranked={ranked} model={model} evals={evals} profile={profile} goSettings={() => go('settings')} />}
          {tab === 'settings' && <SettingsView settings={settings} setSettings={setSettings} aiCfg={aiCfg} setAiCfg={setAiCfg} llm={llm} checked={llmChecked} />}
          {!profile && !['company', 'settings'].includes(tab) && !busy && (
            <div className="empty"><h2>Add your company profile to start</h2><p>BidPilot checks every tender against your turnover, past projects and certificates. Fill in the profile, or load the sample contractor.</p>
              <div className="acts" style={{ display: 'flex', gap: 8 }}><button className="btn ink" onClick={() => go('company')}>Create profile</button><button className="btn" onClick={loadSample}>Load sample</button></div></div>
          )}
        </main>
      </div>

      {drawer && <Drawer r={drawer} docId={docFor(drawer.tender.id)?.id} onClose={() => setDrawer(null)} openDecision={openDecision} pick={pick} priceFor={priceFor} />}
      {drag && <div className="dropzone">Drop tender documents (PDF, Word, text), a tender list or bid history (CSV, Excel) or a company profile (JSON)</div>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
