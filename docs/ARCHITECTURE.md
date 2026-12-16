# Architecture

```mermaid
flowchart LR
  subgraph Inputs
    P[Company profile JSON]
    L[Open tenders CSV/XLSX]
    H[Bid history CSV/XLSX]
    D[Tender docs PDF/DOCX/TXT]
  end
  subgraph Engine["src/engine (TypeScript, browser + Node)"]
    PA[parsers.ts] --> TB[tables.ts<br/>header mapping]
    PA --> TX[tenderExtract.ts<br/>dates, money, criteria,<br/>clauses, checklist]
    FIT[fit.ts<br/>capability fit, similar work]
    WM[winmodel.ts<br/>logistic regression,<br/>price-to-win, drivers]
    DS[discovery.ts<br/>rank open tenders]
    EV[evaluate.ts<br/>eligibility, risks,<br/>score, decision, queries]
    RP[report.ts<br/>memo HTML/MD, Excel]
  end
  subgraph AI["src/ai"]
    LLM[llm.ts providers] --> TK[tasks.ts<br/>AI extraction, memo,<br/>pre-bid letter, Q&A]
  end
  L & H --> PA
  D --> PA
  TB --> DS & WM
  P --> FIT
  FIT --> DS & EV & WM
  WM --> DS & EV
  TX --> EV --> RP
  EV --> TK
  DS --> TK
  TK -.fills gaps.-> TX
  EV & DS --> UI[React UI]
  UI -- /api/llm --> SV[server.mjs proxy] --> M[(Claude / OpenAI-compatible / Ollama)]
```

## Modules

| Module | Responsibility |
|---|---|
| `parsers.ts` | PDF (text positions to tables), Excel/CSV, Word, text. Shared with TenderLens. |
| `tenderExtract.ts` | Splits the tender into sections (eligibility, commercial, documents) by headings, joins wrapped lines, then extracts estimated cost, EMD, fee, dates, PBG %, LD % per week and cap, payment days, firm price, MSE exemption, consortium clause, the criteria list and the document list. |
| `fit.ts` | Keyword normalisation with synonyms (towers→tower, BESS→battery, OFC→fibre). `capabilityFit` scores a tender against capabilities and project tags. `isSimilar` tests a past project against a "similar work means A or B such as C" definition, alternative by alternative. |
| `winmodel.ts` | Logistic regression (L2, gradient descent) on standardised features: capability fit, competitors, log size vs turnover, quote/estimate, client type. Leave-one-out accuracy against the majority-class baseline. `priceToWin` sweeps quotes from 80% to 105% of the estimate and maximises win probability × (quote − cost). `drivers` turns weights into odds statements. |
| `discovery.ts` | Fit score (0–100) = capability 35 + location 10 + size 15 + time 10 + win chance 30. Pursue ≥ 85, Review ≥ 65, otherwise Skip; closed, out-of-capability or oversized tenders are always Skip. |
| `evaluate.ts` | Checks each criterion: turnover (absolute or % of estimate), net worth, experience slabs (3 × 40% / 2 × 50% / 1 × 80% of estimate within N years, on similar work only), certifications, OEM letters, local content. Flags risks. Scores five parts, applies the decision rule, writes queries, checklist and calendar. |
| `report.ts` | Bid memo as HTML (print to PDF) and Markdown; pipeline workbook with 7 sheets. |
| `ai/tasks.ts` | AI tender extraction merged into rule results (rules win), management memo, pre-bid letter, Q&A. Prompts carry a fact sheet of computed values and instruct the model to quote them. |

## Decision rule

| Condition | Decision |
|---|---|
| Bid date passed | No-bid |
| Any mandatory gap, consortium allowed | Consortium / partner |
| Any mandatory gap, no consortium | No-bid |
| Score ≥ 70 and no high-risk clause | Bid |
| Score ≥ 50 (or ≥ 70 with a high-risk clause) | Bid with conditions |
| Otherwise | No-bid |

Score = weighted average of eligibility (30), strategic fit (20), commercial terms (15), contract risk (15) and win chance (20). Users can change the weights.

## Why these choices

- **Deterministic first.** A bid decision has legal and financial weight. Every status and number traces to a rule and to a line in the tender, so BD can defend it.
- **Small, explainable model.** Logistic regression on a few features works with 50–200 past bids, trains in milliseconds in the browser, and its weights read as plain statements ("each extra competitor lowers the odds by 10%"). A gradient-boosted model could replace it once the history grows.
- **Client-side processing.** Tenders and bid history stay in the browser. Text reaches a model only when the user asks for an AI feature, and with the Ollama option it never leaves the company network.
- **Shared core with TenderLens.** One parsing layer serves buy-side and sell-side apps.

## Data handling

The server stores nothing. The browser keeps settings in local storage and an optional API key in session storage. No tender data persists after the tab closes unless exported.
