# BidPilot

AI bid/no-bid assistant for Sales and Business Development teams that win work through tenders. BidPilot tells you which open tenders to chase, whether you qualify, what the contract risks are, what price gives the best expected margin, and drafts the pre-bid queries and the memo for management.

**Live demo:** https://claude.ai/artifact/FEwAbneigjZLuPS76yFMWb (opens with sample data loaded)
**Demo video:** [docs/demo/bidpilot-demo.mp4](docs/demo/bidpilot-demo.mp4) (walkthrough of every screen)

![Today: the deadline runway](docs/screenshots/01-today.png)

| | |
|---|---|
| ![Pipeline board](docs/screenshots/02-pipeline.png) | ![Bid decision room](docs/screenshots/03-decision.png) |
| ![Consortium decision](docs/screenshots/03b-consortium.png) | ![Price to win](docs/screenshots/05-pricing.png) |

![Mobile](docs/screenshots/07-mobile.png)

## Product design

BidPilot is built for daily use by a BD team, so it opens on what needs attention today rather than on a report.

| Screen | Question it answers |
|---|---|
| **Today** | What closes soon, and what is waiting for a decision? The deadline runway places every live tender at its due date, sized by value. Amber circles are worth pursuing, and the shaded zone marks tenders that leave less than the minimum preparation time. |
| **Pipeline** | Which tenders should we chase? A board with Pursue, Review and Skip columns, plus a table view. Each card opens a drawer that shows how its fit score adds up. |
| **Bid decisions** | Should we bid on this one, and on what terms? A decision room with the verdict and score, key dates and money, then eligibility, contract risks, pre-bid queries, checklist and the AI memo. The right column holds the score breakdown, price to win and exports. |
| **Pricing** | What should we quote? A price simulator built on the win model, plus what drives the company's wins and its record by category. |
| **Company** | What do we qualify on? Turnover, credentials and past projects, all editable, with every check updating straight away. |
| **Ask BidPilot** | Questions about the pipeline, answered from the computed facts. |

Visual identity: cockpit navy and runway amber, with Bricolage Grotesque for headings and Figtree for the interface. TenderLens uses a different palette and layout.

## The business problem

A B2B infrastructure or green-energy company bids for PSU, government and corporate work: telecom towers, fibre, solar, EV chargers, UPS, surveillance. Each tender runs to dozens of pages. The BD team reads every one to answer four questions:

1. Is this worth our time?
2. Do we meet the eligibility criteria (turnover, similar work, certificates, OEM letters)?
3. What in the contract could hurt us (uncapped penalties, unlimited liability, 90-day payments)?
4. What should we quote?

Done by hand, that takes 4 to 8 hours per tender. Teams skip tenders they could win, bid on ones they can't, and miss clauses that cost money later.

## What BidPilot does

| Step | What happens | AI technique |
|---|---|---|
| **1. Discover** | Import the open-tender list from a portal export (CSV/Excel). Each tender gets a fit score from capability match, location, size against turnover, time left and win chance, with the reasons shown. | Text similarity, rule scoring |
| **2. Predict** | A win-probability model trains in the browser on your past bids (won/lost, client type, value, competitors, your price vs L1). It shows what drives your wins. | Logistic regression with leave-one-out validation |
| **3. Price** | A price-to-win curve shows win chance and expected margin at every quote level and recommends the price band with the best expected margin. | Prescriptive analytics on the model |
| **4. Check** | Upload the NIT/RFP (PDF, Word or text). BidPilot extracts dates, EMD, PBG, LD, payment terms and every eligibility criterion, then tests each one against your company profile, including the 3/2/1 similar-work rule. | Document extraction (rules, AI fallback) |
| **5. Decide** | Risk flags for timeline, uncapped LD, unlimited liability, deferred payments, revenue share, firm prices and more. A weighted score gives Bid, Bid with conditions, Consortium/partner or No-bid, with reasons. | Rule engine plus weighted scoring |
| **6. Act** | Pre-bid queries are generated from the risks. AI drafts the formal pre-bid letter and a one-page memo for the MD. Also: submission checklist, deadline countdown and exports (Excel, HTML/PDF, Markdown). | LLM generation grounded on computed facts |

The engine computes every number. The model drafts text and answers questions but never changes a figure.

## Sample data

All names and numbers in `samples/` are invented.

| File | Contents |
|---|---|
| `company-profile.json` | Bidder profile: 3-year turnover, net worth, certifications, OEM letters, states, 9 completed projects |
| `open-tenders.csv` | 25 open tenders across telecom, solar, EV, CCTV, roads, medical and more |
| `bid-history.csv` | 72 past bids with result |
| `tenders/T1_Telecom_Masts_BDNL.pdf` | Telecom mast tender, expected **Bid** |
| `tenders/T2_Solar_BESS_NGECL.docx` | Solar + BESS EPC, expected **Consortium / partner** (no BESS experience, no BESS OEM letter) |
| `tenders/T3_EV_Chargers_ACUB.txt` | EV chargers with O&M, expected **Bid with conditions** (uncapped LD, unlimited liability, 6 days left) |

Results on this data: 10 of 25 tenders marked Pursue, ₹112 Cr pursue pipeline, ₹42 Cr probability-weighted. The win model reaches 74% leave-one-out accuracy against a 63% baseline. Sample outputs are in `sample-outputs/`: `pipeline.xlsx` (7 sheets), a bid memo per tender in HTML, PDF and Markdown, and `analysis.json`.

## Quick start

```bash
npm install
npm run dev                                   # http://localhost:5173
npm test                                      # 10 tests incl. end-to-end on the samples
npm run analyze -- samples --out sample-outputs --date 2026-12-16
```

With AI (server keeps the key):

```bash
npm run build
ANTHROPIC_API_KEY=sk-ant-... npm start                                  # http://localhost:8080
LLM_BASE_URL=http://localhost:11434/v1 LLM_MODEL=llama3.1 npm start      # local Ollama, no data leaves the network
```

Docker: `docker build -t bidpilot . && docker run -p 8080:8080 -e ANTHROPIC_API_KEY=... bidpilot`

## Repository layout

```
src/engine/        parsers, tender extraction, fit, win model, evaluation, reports (TypeScript, browser + Node)
src/ai/            LLM providers; AI extraction, memo, pre-bid letter, Q&A
src/ui/            React app
cli/analyze.ts     batch run on a folder
server/            static app + LLM proxy
tests/             Vitest suite
samples/           sample data and the generator script
sample-outputs/    outputs produced by the CLI from the samples
docs/              architecture, deployment, business case, screenshots, demo video
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Business case and rollout](docs/BUSINESS-CASE.md)
- [AI roadmap across business functions](https://claude.ai/artifact/BJenpHffq6qm94QJLdMeZc): 24 further use cases, shared platform and a 12-month plan

## Relation to Task 1 (TenderLens)

TenderLens works on the **buying** side: it evaluates vendor quotations for the procurement team. BidPilot works on the **selling** side: it decides which customer tenders to pursue and at what price. Both reuse one document-reading core (`parsers.ts`), the same pattern a company would use to run several AI applications on one platform.

## Limits

- Scanned (image-only) tenders need OCR or a vision model.
- The win model needs about 30+ past bids to be useful; the sample has 72. It learns correlations from your history, not causes.
- Eligibility wording varies across authorities. The rules cover common PSU formats; the AI re-read handles the rest, and a person should confirm every Gap before a no-bid.
