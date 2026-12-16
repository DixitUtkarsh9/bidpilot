import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import * as E from '../src/engine';
import type { CompanyProfile, TenderEvaluation, WinModel } from '../src/engine';

const S = join(__dirname, '..', 'samples');
let deps: E.ParserDeps;
const load = async (p: string) => { const b = readFileSync(join(S, p)); return E.parseFile(p.split('/').pop()!, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), deps); };
const settings = { ...E.DEFAULT_SETTINGS, analysisDate: '2026-12-16' };
let profile: CompanyProfile;
let model: WinModel;
const ev: Record<string, TenderEvaluation> = {};

beforeAll(async () => {
  deps = { pdfjs: await import('pdfjs-dist/legacy/build/pdf.mjs'), XLSX, mammoth };
  profile = E.parseProfile(readFileSync(join(S, 'company-profile.json'), 'utf8'));
  model = E.trainWinModel(E.gridToPastBids((await load('bid-history.csv')).tables[0]), profile)!;
  for (const [k, f] of [['T1', 'tenders/T1_Telecom_Masts_BDNL.pdf'], ['T2', 'tenders/T2_Solar_BESS_NGECL.docx'], ['T3', 'tenders/T3_EV_Chargers_ACUB.txt']]) {
    ev[k] = E.evaluateTender(E.extractTender(await load(f)), profile, settings, model);
  }
});

describe('helpers', () => {
  it('reads Indian money and dates', () => {
    expect(E.money('Rs 18.50 Crore')).toBe(185000000);
    expect(E.money('Rs 37,00,000')).toBe(3700000);
    expect(E.parseDate('08-01-2027 up to 15:00 hrs')).toBe('2027-01-08');
    expect(E.parseDate('NIT BDNL/2026-27/014 dated 10-12-2026')).toBe('2026-12-10');
  });
  it('matches similar work across alternatives', () => {
    const ups = profile.experience.find((e) => /UPS/.test(e.title))!;
    expect(E.isSimilar('supply and installation of EV chargers or power electronics equipment such as UPS or converters', ups).ok).toBe(true);
    const solar = profile.experience.find((e) => /1.5 MWp/.test(e.title))!;
    expect(E.isSimilar('solar PV power plant with battery energy storage system of at least 1 MWh', solar).ok).toBe(false);
  });
});

describe('extraction', () => {
  it('pulls key facts from the PDF tender', () => {
    const d = ev.T1.doc;
    expect([d.estimatedCost, d.emd, d.bidDue, d.preBid, d.pbgPct, d.ldPctPerWeek, d.ldCapPct, d.paymentDays]).toEqual([185000000, 3700000, '2027-01-08', '2026-12-23', 5, 0.5, 10, 45]);
    expect(d.criteria.map((c) => c.type)).toEqual(['turnover', 'experience', 'networth', 'certification', 'local-content']);
    expect(d.criteria[1].slabs).toEqual([{ count: 3, pct: 40 }, { count: 2, pct: 50 }, { count: 1, pct: 80 }]);
    expect(d.documents.length).toBe(7);
  });
  it('reads the Word and text tenders, including an uncapped LD and consortium clause', () => {
    expect(ev.T2.doc.consortiumAllowed).toBe(true);
    expect(ev.T2.doc.estimatedCost).toBe(420000000);
    expect(ev.T3.doc.ldCapPct).toBeNull();
    expect(ev.T3.doc.bidDue).toBe('2026-12-22');
  });
});

describe('decisions', () => {
  it('recommends bidding on the telecom masts tender', () => {
    expect(ev.T1.decision).toBe('Bid');
    expect(ev.T1.checks.every((c) => c.status === 'Meets')).toBe(true);
    expect(ev.T1.checks.find((c) => c.criterion.type === 'experience')!.evidence).toMatch(/85 ground based masts/);
  });
  it('sends the solar + BESS tender to a consortium because of experience and OEM gaps', () => {
    expect(ev.T2.decision).toBe('Consortium / partner');
    expect(ev.T2.checks.filter((c) => c.status === 'Gap').map((c) => c.criterion.type).sort()).toEqual(['experience', 'oem']);
    expect(ev.T2.risks.some((r) => r.area === 'Liability' && r.severity === 'High')).toBe(true);
  });
  it('bids on the EV tender only with conditions and queries', () => {
    expect(ev.T3.decision).toBe('Bid with conditions');
    expect(ev.T3.risks.filter((r) => r.severity === 'High').map((r) => r.area).sort()).toEqual(['Liability', 'Liquidated damages', 'Timeline']);
    expect(ev.T3.queries.some((q) => /cap on liquidated damages/.test(q))).toBe(true);
  });
});

describe('win model and discovery', () => {
  it('beats the majority-class baseline on past bids', () => {
    expect(model.trainedOn).toBe(72);
    expect(model.accuracy).toBeGreaterThan(model.baseline);
  });
  it('lowers win chance as the quote rises', () => {
    const x = { category: 'Telecom towers', clientType: 'PSU', value: 185000000, competitors: 6 };
    expect(E.predictWin(model, { ...x, quoteRatio: 0.88 }, profile)).toBeGreaterThan(E.predictWin(model, { ...x, quoteRatio: 1.0 }, profile));
  });
  it('ranks core tenders above unrelated ones', async () => {
    const ranked = E.rankTenders(E.gridToOpenTenders((await load('open-tenders.csv')).tables[0]), profile, model, settings);
    expect(ranked).toHaveLength(25);
    const pos = (re: RegExp) => ranked.findIndex((r) => re.test(r.tender.title));
    expect(pos(/ground based masts \(30 m\)/)).toBeLessThan(pos(/Four-laning/));
    expect(ranked.find((r) => /Four-laning/.test(r.tender.title))!.priority).toBe('Skip');
    expect(ranked.find((r) => /50 MW solar park/.test(r.tender.title))!.priority).toBe('Skip');
  });
});
