// Win-probability model trained in the browser on the company's own bid history.
// Logistic regression with L2 regularisation on standardised features. Small, explainable and
// fast enough to retrain on every edit. Also gives a price-to-win curve per tender.

import type { CompanyProfile, PastBid, PricePoint, WinModel } from './types';
import { avgTurnover, capabilityFit } from './fit';
import { median } from './util';

export interface WinInput { category: string; clientType: string; value: number; competitors: number; quoteRatio: number }

function featureNames(clientTypes: string[]): string[] {
  return ['Capability fit', 'Competitors', 'Size vs turnover', 'Our price vs estimate', ...clientTypes.slice(1).map((c) => `Client: ${c}`)];
}

function rawFeatures(x: WinInput, profile: CompanyProfile, clientTypes: string[], turnover: number): number[] {
  return [
    capabilityFit(x.category, profile),
    x.competitors,
    Math.log(Math.max(x.value, 1) / Math.max(turnover, 1)),
    x.quoteRatio,
    ...clientTypes.slice(1).map((c) => (x.clientType === c ? 1 : 0)),
  ];
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

function fit(X: number[][], y: number[], l2 = 0.05, iters = 1500, lr = 0.3): number[] {
  const d = X[0].length;
  const w = new Array(d + 1).fill(0);
  const n = X.length;
  for (let it = 0; it < iters; it++) {
    const g = new Array(d + 1).fill(0);
    for (let i = 0; i < n; i++) {
      let z = w[0];
      for (let j = 0; j < d; j++) z += w[j + 1] * X[i][j];
      const e = sigmoid(z) - y[i];
      g[0] += e;
      for (let j = 0; j < d; j++) g[j + 1] += e * X[i][j];
    }
    w[0] -= (lr * g[0]) / n;
    for (let j = 0; j < d; j++) w[j + 1] -= lr * (g[j + 1] / n + l2 * w[j + 1]);
  }
  return w;
}

export function trainWinModel(bids: PastBid[], profile: CompanyProfile): WinModel | null {
  if (bids.length < 12 || !bids.some((b) => b.won) || bids.every((b) => b.won)) return null;
  const clientTypes = [...new Set(['PSU', ...bids.map((b) => b.clientType)])];
  const turnover = avgTurnover(profile);
  const raw = bids.map((b) => rawFeatures(b, profile, clientTypes, turnover));
  const d = raw[0].length;
  const means = Array.from({ length: d }, (_, j) => raw.reduce((s, r) => s + r[j], 0) / raw.length);
  const stds = Array.from({ length: d }, (_, j) => Math.sqrt(raw.reduce((s, r) => s + (r[j] - means[j]) ** 2, 0) / raw.length) || 1);
  const X = raw.map((r) => r.map((v, j) => (v - means[j]) / stds[j]));
  const y: number[] = bids.map((b) => (b.won ? 1 : 0));
  const weights = fit(X, y);
  // leave-one-out accuracy (fewer iterations: it is only an estimate)
  let correct = 0;
  for (let i = 0; i < X.length; i++) {
    const w = fit(X.filter((_, k) => k !== i), y.filter((_, k) => k !== i), 0.05, 400, 0.3);
    const p = sigmoid(w[0] + X[i].reduce((s, v, j) => s + v * w[j + 1], 0));
    if ((p >= 0.5 ? 1 : 0) === y[i]) correct++;
  }
  const winRate = y.reduce((a, b) => a + b, 0) / y.length;
  const categoryStats: WinModel['categoryStats'] = {};
  for (const cat of new Set(bids.map((b) => b.category))) {
    const bs = bids.filter((b) => b.category === cat);
    const won = bs.filter((b) => b.won);
    categoryStats[cat] = {
      bids: bs.length,
      wins: won.length,
      avgCompetitors: bs.reduce((s, b) => s + b.competitors, 0) / bs.length,
      medianL1: median(bs.map((b) => b.l1Ratio)) ?? 0.92,
      medianWinQuote: median(won.map((b) => b.quoteRatio)),
    };
  }
  return {
    features: featureNames(clientTypes), weights, means, stds, trainedOn: bids.length, winRate,
    accuracy: correct / X.length, baseline: Math.max(winRate, 1 - winRate), categoryStats, clientTypes,
  };
}

export function predictWin(m: WinModel, x: WinInput, profile: CompanyProfile): number {
  const r = rawFeatures(x, profile, m.clientTypes, avgTurnover(profile));
  const z = m.weights[0] + r.reduce((s, v, j) => s + ((v - m.means[j]) / m.stds[j]) * m.weights[j + 1], 0);
  return sigmoid(z);
}

/** Closest category in the bid history for a free-text tender title. */
export function nearestCategory(m: WinModel, text: string): string | null {
  let best: string | null = null;
  let bs = 0;
  for (const cat of Object.keys(m.categoryStats)) {
    const s = capabilityFitText(cat, text);
    if (s > bs) { bs = s; best = cat; }
  }
  return bs >= 0.34 ? best : null;
}
function capabilityFitText(cat: string, text: string): number {
  const fake = { capabilities: [cat], experience: [] } as unknown as CompanyProfile;
  return capabilityFit(text, fake);
}

export function expectedCompetitors(m: WinModel, category: string | null): number {
  if (category && m.categoryStats[category]) return Math.round(m.categoryStats[category].avgCompetitors);
  const all = Object.values(m.categoryStats);
  return Math.round(all.reduce((s, c) => s + c.avgCompetitors * c.bids, 0) / Math.max(1, all.reduce((s, c) => s + c.bids, 0)));
}

/** Win probability and expected margin across price points; returns the curve and the best point. */
export function priceToWin(m: WinModel, x: Omit<WinInput, 'quoteRatio'>, profile: CompanyProfile, costRatio: number): { curve: PricePoint[]; best: PricePoint } {
  const curve: PricePoint[] = [];
  for (let r = 0.8; r <= 1.0501; r += 0.005) {
    const ratio = Math.round(r * 1000) / 1000;
    const winProb = predictWin(m, { ...x, quoteRatio: ratio }, profile);
    curve.push({ ratio, winProb, expectedMargin: winProb * (ratio - costRatio) * x.value });
  }
  const best = curve.reduce((a, b) => (b.expectedMargin > a.expectedMargin ? b : a));
  return { curve, best };
}

/** Plain-language effect of each feature, as an odds multiplier for a meaningful unit change. */
export function drivers(m: WinModel): { feature: string; effect: number; text: string }[] {
  return m.features.map((f, j) => {
    const perUnit = m.weights[j + 1] / m.stds[j];
    const [step, unit] = f === 'Competitors' ? [1, 'Each extra competitor']
      : f === 'Our price vs estimate' ? [0.01, 'Quoting 1% higher']
      : f === 'Capability fit' ? [0.1, 'A 10-point closer capability match']
      : f === 'Size vs turnover' ? [Math.LN2, 'A tender twice as large (relative to turnover)']
      : [1, `A ${f.replace('Client: ', '')} client instead of a PSU`];
    const odds = Math.exp(perUnit * (step as number));
    const text = `${unit} ${odds >= 1 ? 'raises' : 'lowers'} the odds of winning ${odds >= 1 ? `by ${Math.round((odds - 1) * 100)}%` : `by ${Math.round((1 - odds) * 100)}%`}.`;
    return { feature: f, effect: Math.log(odds), text };
  }).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}
