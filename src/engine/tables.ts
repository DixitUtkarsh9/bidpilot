// Turn spreadsheet grids (CSV / Excel exports from tender portals or CRM) into typed rows.
// Header names are matched loosely so common export formats work without mapping.

import type { CompanyProfile, Grid, OpenTender, PastBid } from './types';
import { parseDate, parseNumber } from './util';

type Map<K extends string> = Partial<Record<K, number>>;

function headerIndex<K extends string>(rows: string[][], spec: Record<K, RegExp>, need: NoInfer<K>[]): { at: number; map: Map<K> } | null {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const map: Map<K> = {};
    rows[i].forEach((c, k) => {
      const v = c.toLowerCase().trim();
      for (const key of Object.keys(spec) as K[]) if (map[key] === undefined && spec[key].test(v)) { map[key] = k; break; }
    });
    if (need.every((n) => map[n] !== undefined)) return { at: i, map };
  }
  return null;
}

const OPEN_SPEC = {
  id: /tender (id|no|ref)|^ref|nit|^id$|reference/,
  title: /title|name of work|description|work/,
  authority: /authority|organi[sz]ation|department|buyer|client/,
  category: /category|segment|type/,
  state: /state|location|region/,
  value: /value|estimated|cost|amount/,
  due: /due|closing|last date|deadline|submission/,
  portal: /portal|source/,
};

export function gridToOpenTenders(grid: Grid): OpenTender[] {
  const h = headerIndex(grid.rows, OPEN_SPEC, ['title', 'value']);
  if (!h) return [];
  const g = (r: string[], k: keyof typeof OPEN_SPEC) => (h.map[k] !== undefined ? (r[h.map[k]!] || '').trim() : '');
  return grid.rows.slice(h.at + 1).filter((r) => g(r, 'title')).map((r, i) => ({
    id: g(r, 'id') || `T${i + 1}`,
    title: g(r, 'title'),
    authority: g(r, 'authority'),
    category: g(r, 'category') || g(r, 'title'),
    state: g(r, 'state'),
    value: parseNumber(g(r, 'value')) ?? 0,
    dueDate: parseDate(g(r, 'due')) ?? '',
    portal: g(r, 'portal') || undefined,
  }));
}

const BID_SPEC = {
  id: /bid (id|no)|^id$|ref/,
  date: /date/,
  category: /category|segment|type of work/,
  client: /client|customer|buyer/,
  value: /value|estimated|tender value|amount/,
  competitors: /competitor|bidders|participants/,
  quote: /our (quote|price|bid)/,
  l1: /\bl1\b|lowest|winning/,
  result: /result|status|outcome|won/,
};

export function gridToPastBids(grid: Grid): PastBid[] {
  const h = headerIndex(grid.rows, BID_SPEC, ['category', 'result']);
  if (!h) return [];
  const g = (r: string[], k: keyof typeof BID_SPEC) => (h.map[k] !== undefined ? (r[h.map[k]!] || '').trim() : '');
  const ratio = (s: string) => { const n = parseNumber(s); return n === null ? NaN : n > 3 ? n / 100 : n; };
  return grid.rows.slice(h.at + 1).filter((r) => g(r, 'category') && g(r, 'result')).map((r, i) => ({
    id: g(r, 'id') || `B${i + 1}`,
    date: parseDate(g(r, 'date')) ?? g(r, 'date'),
    category: g(r, 'category'),
    clientType: g(r, 'client') || 'PSU',
    value: parseNumber(g(r, 'value')) ?? 0,
    competitors: parseNumber(g(r, 'competitors')) ?? 6,
    quoteRatio: ratio(g(r, 'quote')),
    l1Ratio: ratio(g(r, 'l1')),
    won: /^(won|win|yes|y|1|awarded|l1)$/i.test(g(r, 'result')),
  })).filter((b) => Number.isFinite(b.quoteRatio));
}

export function parseProfile(json: string): CompanyProfile {
  const p = JSON.parse(json);
  if (!p || !Array.isArray(p.turnover) || !Array.isArray(p.experience)) throw new Error('Profile JSON needs "turnover" and "experience" arrays.');
  return {
    name: String(p.name ?? 'Company'), note: p.note,
    turnover: p.turnover.map((t: any) => ({ fy: String(t.fy), amount: +t.amount || 0 })),
    netWorth: +p.netWorth || 0, msme: !!p.msme, startup: !!p.startup, localContentPct: +p.localContentPct || 0,
    certifications: (p.certifications ?? []).map(String), oemAuthorizations: (p.oemAuthorizations ?? []).map(String),
    states: (p.states ?? []).map(String), capabilities: (p.capabilities ?? []).map(String),
    maxPaymentDays: +p.maxPaymentDays || 60, maxPbgPct: +p.maxPbgPct || 5, targetMarginPct: +p.targetMarginPct || 10,
    experience: p.experience.map((e: any) => ({ title: String(e.title), client: e.client, value: +e.value || 0, year: +e.year || 0, tags: (e.tags ?? []).map(String) })),
  };
}
