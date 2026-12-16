// Rank a list of open tenders: which ones deserve the BD team's time?

import type { CompanyProfile, FitResult, OpenTender, Settings, WinModel } from './types';
import { avgTurnover, capabilityFit, clientTypeOf } from './fit';
import { expectedCompetitors, nearestCategory, priceToWin } from './winmodel';
import { fmtShort } from './util';

export function daysBetween(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return NaN;
  return Math.round((Date.parse(toIso + 'T00:00:00Z') - Date.parse(fromIso + 'T00:00:00Z')) / 86400000);
}

export function rankTenders(list: OpenTender[], profile: CompanyProfile, model: WinModel | null, s: Settings): FitResult[] {
  const turnover = avgTurnover(profile);
  return list.map((t) => {
    const reasons: FitResult['reasons'] = [];
    const fit = Math.max(capabilityFit(t.category, profile), capabilityFit(t.title, profile));
    const capPts = Math.round(fit * 35);
    reasons.push({ label: fit >= 0.7 ? 'Core capability' : fit >= 0.4 ? 'Partial capability match' : 'Outside current capabilities', effect: capPts });

    const home = profile.states.some((st) => st.toLowerCase() === t.state.toLowerCase());
    const locPts = home ? 10 : 3;
    reasons.push({ label: home ? `Operates in ${t.state}` : `No presence in ${t.state || 'stated location'}`, effect: locPts });

    const ratio = turnover ? t.value / turnover : 0;
    let sizePts = 15;
    let sizeLabel = 'Size fits turnover';
    if (ratio > 1.2) { sizePts = 0; sizeLabel = `Too large: ${fmtShort(t.value)} vs average turnover ${fmtShort(turnover)}`; }
    else if (ratio > 0.6) { sizePts = 5; sizeLabel = 'Large relative to turnover (eligibility risk)'; }
    else if (ratio < 0.02) { sizePts = 6; sizeLabel = 'Very small ticket'; }
    reasons.push({ label: sizeLabel, effect: sizePts });

    const daysLeft = daysBetween(s.analysisDate, t.dueDate);
    const timePts = !Number.isFinite(daysLeft) ? 5 : daysLeft < 0 ? 0 : daysLeft < s.minDaysToPrepare ? 3 : 10;
    reasons.push({ label: !Number.isFinite(daysLeft) ? 'Due date unknown' : daysLeft < 0 ? 'Closed' : `${daysLeft} days to bid`, effect: timePts });

    let winProb = 0.3;
    if (model) {
      const cat = nearestCategory(model, `${t.category} ${t.title}`);
      const x = { category: t.category, clientType: clientTypeOf(t.authority), value: t.value, competitors: expectedCompetitors(model, cat) };
      winProb = priceToWin(model, x, profile, s.costRatio).best.winProb;
    }
    const winPts = Math.round(Math.min(1, winProb / 0.5) * 30);
    reasons.push({ label: `Win chance ${Math.round(winProb * 100)}% at the best price point`, effect: winPts });

    const fitScore = Math.min(100, capPts + locPts + sizePts + timePts + winPts);
    const priority: FitResult['priority'] = daysLeft < 0 || fit < 0.25 || ratio > 1.2 ? 'Skip' : fitScore >= 85 ? 'Pursue' : fitScore >= 65 ? 'Review' : 'Skip';
    return { tender: t, fitScore, reasons, daysLeft, winProb, expectedValue: t.value * winProb, priority };
  }).sort((a, b) => b.fitScore - a.fitScore);
}
