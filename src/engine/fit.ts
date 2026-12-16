// Text matching helpers: how well a tender (title or category) fits the company's capabilities,
// whether a past project counts as "similar work", and what kind of client an authority is.

import type { CompanyProfile, Experience } from './types';

const STOP = new Set([
  'the', 'and', 'of', 'for', 'with', 'at', 'in', 'on', 'to', 'a', 'an', 'or', 'by', 'its', 'such', 'as', 'including', 'incl',
  'supply', 'supplying', 'installation', 'install', 'installing', 'erection', 'testing', 'commissioning', 'design', 'designing',
  'work', 'works', 'job', 'project', 'projects', 'nos', 'no', 'equipment', 'system', 'systems', 'services', 'service', 'based',
  'least', 'minimum', 'maximum', 'operation', 'maintenance', 'om', 'year', 'years', 'new', 'sites', 'site', 'etc', 'other',
  'similar', 'turnkey', 'complete', 'all', 'up', 'from', 'which', 'any',
]);
const SYN: Record<string, string> = {
  towers: 'tower', masts: 'mast', poles: 'pole', chargers: 'charger', charging: 'charger', converters: 'converter',
  electronics: 'electronic', meters: 'meter', cameras: 'camera', ofc: 'fibre', fiber: 'fibre', optical: 'fibre',
  photovoltaic: 'pv', modules: 'module', batteries: 'battery', bess: 'battery', storage: 'battery', cctv: 'surveillance',
  ups: 'ups', 'e-bus': 'bus', buses: 'bus', pumps: 'pump', lights: 'light', lighting: 'light', substations: 'substation',
  scanners: 'scanner', ev: 'ev', telecommunication: 'telecom', gbm: 'mast',
};

export function keyTokens(s: string): string[] {
  return [...new Set(s.toLowerCase().replace(/[^a-z0-9+ -]/g, ' ').split(/[\s-]+/)
    .map((t) => SYN[t] ?? (t.length > 4 && t.endsWith('s') ? t.slice(0, -1) : t))
    .map((t) => SYN[t] ?? t)
    .filter((t) => t && !STOP.has(t) && !/^\d+$/.test(t) && t.length > 1))];
}

/** Share of `needle` key tokens found in `hay`. */
export function coverage(needle: string, hay: string): number {
  const n = keyTokens(needle);
  if (!n.length) return 0;
  const h = new Set(keyTokens(hay));
  return n.filter((t) => h.has(t)).length / n.length;
}

/** 0..1: how close a tender title/category is to what the company already does. */
export function capabilityFit(text: string, profile: CompanyProfile): number {
  const pool = [...profile.capabilities, ...profile.experience.flatMap((e) => e.tags)];
  let best = 0;
  for (const cap of pool) {
    const c = coverage(cap, text);               // capability fully present in the tender text
    const r = coverage(text, cap);               // tender keywords covered by the capability
    best = Math.max(best, c * 0.75 + r * 0.25);
  }
  return Math.round(best * 100) / 100;
}

/** Does a past project count as "similar work" for a tender definition like "A or B such as C"? */
export function isSimilar(definition: string | undefined, exp: Experience, fallbackTitle?: string): { ok: boolean; score: number } {
  const def = definition || fallbackTitle || '';
  if (!def) return { ok: false, score: 0 };
  const hay = `${exp.title} ${exp.tags.join(' ')}`;
  const alts = def.split(/\bor\b|\/|;/i).map((a) => a.trim()).filter((a) => keyTokens(a).length);
  let best = 0;
  for (const a of alts) best = Math.max(best, coverage(a, hay));
  return { ok: best >= 0.6, score: Math.round(best * 100) / 100 };
}

export function clientTypeOf(authority: string): string {
  const a = authority.toLowerCase();
  if (/telecom operator|tower company|private|operator rfq|pvt|llp/.test(a)) return /telecom|tower/.test(a) ? 'Telecom operator' : 'Private';
  if (/ltd|limited|corporation|corp\b|psu|company/.test(a)) return 'PSU';
  return 'Government';
}

export function avgTurnover(p: CompanyProfile, years = 3): number {
  const t = [...p.turnover].sort((a, b) => b.fy.localeCompare(a.fy)).slice(0, years);
  return t.length ? t.reduce((s, x) => s + x.amount, 0) / t.length : 0;
}
