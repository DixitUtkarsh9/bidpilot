// BidPilot data model.

export interface Grid { name?: string; rows: string[][] }

export interface RawDoc {
  id: string;
  fileName: string;
  ext: string;
  text: string;
  tables: Grid[];
  pages?: number;
  sizeBytes?: number;
}

// ------------------------------------------------------------ company

export interface Experience {
  title: string;
  client?: string;
  value: number;          // INR
  year: number;           // completion year
  tags: string[];
}

export interface CompanyProfile {
  name: string;
  note?: string;
  turnover: { fy: string; amount: number }[];
  netWorth: number;
  msme: boolean;
  startup: boolean;
  localContentPct: number;
  certifications: string[];
  oemAuthorizations: string[];
  states: string[];
  capabilities: string[];
  maxPaymentDays: number;
  maxPbgPct: number;
  targetMarginPct: number;
  experience: Experience[];
}

// ------------------------------------------------------------ tender list (discovery)

export interface OpenTender {
  id: string;
  title: string;
  authority: string;
  category: string;
  state: string;
  value: number;
  dueDate: string;        // ISO
  portal?: string;
}

export interface FitResult {
  tender: OpenTender;
  fitScore: number;       // 0..100
  reasons: { label: string; effect: number }[];
  daysLeft: number;
  winProb: number;        // 0..1 from the win model
  expectedValue: number;  // value x winProb
  priority: 'Pursue' | 'Review' | 'Skip';
}

// ------------------------------------------------------------ bid history (win model)

export interface PastBid {
  id: string;
  date: string;
  category: string;
  clientType: string;
  value: number;
  competitors: number;
  quoteRatio: number;     // our quote / estimate
  l1Ratio: number;        // L1 quote / estimate
  won: boolean;
}

export interface WinModel {
  features: string[];
  weights: number[];      // on standardised features, bias first
  means: number[];
  stds: number[];
  trainedOn: number;
  winRate: number;
  accuracy: number;       // leave-one-out
  baseline: number;       // accuracy of always predicting the majority class
  categoryStats: Record<string, { bids: number; wins: number; avgCompetitors: number; medianL1: number; medianWinQuote: number | null }>;
  clientTypes: string[];
}

export interface PricePoint { ratio: number; winProb: number; expectedMargin: number }

// ------------------------------------------------------------ tender document (deep check)

export type CriterionType = 'turnover' | 'experience' | 'networth' | 'certification' | 'oem' | 'local-content' | 'registration' | 'other';

export interface Criterion {
  id: string;
  type: CriterionType;
  text: string;
  amount?: number;                 // absolute INR threshold
  pctOfEstimate?: number;          // e.g. 30 (% of estimated cost)
  years?: number;                  // look-back window
  slabs?: { count: number; pct: number }[];  // 3/40, 2/50, 1/80 rule
  similarWork?: string;            // definition of similar work
  keyword?: string;                // certificate / OEM name
}

export interface TenderDoc {
  id: string;
  fileName: string;
  ref?: string;
  authority?: string;
  title?: string;
  estimatedCost?: number;
  emd?: number;
  tenderFee?: number;
  bidDue?: string;
  preBid?: string;
  opening?: string;
  completion?: string;
  bidValidityDays?: number;
  pbgPct?: number;
  ldPctPerWeek?: number;
  ldCapPct?: number | null;        // null = no cap stated
  paymentDays?: number;
  paymentText?: string;
  warrantyText?: string;
  firmPrice?: boolean;
  mseExempt?: boolean;
  consortiumAllowed?: boolean;
  criteria: Criterion[];
  clauses: string[];               // sentences of commercial interest
  documents: string[];             // documents to be submitted
  text: string;
  method: 'rules' | 'rules+ai' | 'ai';
  warnings: string[];
}

export type CheckStatus = 'Meets' | 'Gap' | 'Needs evidence' | 'Partial';

export interface CriterionCheck {
  criterion: Criterion;
  status: CheckStatus;
  required: string;
  evidence: string;
  mandatory: boolean;
}

export interface RiskFlag {
  id: string;
  severity: 'High' | 'Medium' | 'Low';
  area: string;
  finding: string;
  ask: string;                     // the pre-bid query or negotiation ask
}

export interface ScorePart { label: string; score: number; weight: number; note: string }

export type Decision = 'Bid' | 'Bid with conditions' | 'Consortium / partner' | 'No-bid';

export interface TenderEvaluation {
  doc: TenderDoc;
  checks: CriterionCheck[];
  risks: RiskFlag[];
  parts: ScorePart[];
  score: number;
  decision: Decision;
  headline: string;
  reasons: string[];
  queries: string[];
  checklist: { item: string; have: boolean | null }[];
  calendar: { label: string; date: string; daysLeft: number }[];
  winProb?: number;
  priceBand?: { low: number; target: number; high: number; ratio: number } | null;
}

export interface Settings {
  analysisDate: string;
  costRatio: number;               // our delivery cost as a share of the estimate (for price-to-win)
  minDaysToPrepare: number;
  weights: { eligibility: number; fit: number; commercial: number; risk: number; win: number };
  value: { tendersPerMonth: number; hoursManual: number; hoursWithTool: number; costPerHour: number; extraBidsPerYear: number; avgWinValue: number; marginPct: number };
}

export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const DEFAULT_SETTINGS: Settings = {
  analysisDate: localToday(),
  costRatio: 0.84,
  minDaysToPrepare: 7,
  weights: { eligibility: 30, fit: 20, commercial: 15, risk: 15, win: 20 },
  value: { tendersPerMonth: 25, hoursManual: 6, hoursWithTool: 1, costPerHour: 1200, extraBidsPerYear: 12, avgWinValue: 60000000, marginPct: 10 },
};
