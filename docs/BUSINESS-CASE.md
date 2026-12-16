# Business case: BidPilot for Sales and Business Development

## Problem

For a company that sells through tenders, the BD team is the bottleneck. Every tender needs someone to read the NIT/RFP, check eligibility, spot risky clauses, get a price from the estimation team and brief management. That takes 4 to 8 hours per tender, so teams screen fewer tenders than the market offers, and decisions depend on who read the document.

Three kinds of loss follow:

1. **Missed revenue:** winnable tenders are never read.
2. **Wasted effort and money:** bids on tenders where the company fails a mandatory criterion lose the effort and tie up the EMD for months.
3. **Bad contracts:** uncapped liquidated damages, unlimited liability, 90-day payments and firm prices on volatile materials get signed without a pre-bid query.

## Users

| User | Uses BidPilot to |
|---|---|
| BD executive | Screen the daily tender list, check eligibility, prepare pre-bid queries and the submission checklist |
| BD / Sales head | Decide bid/no-bid, set the price band, track the pipeline |
| Managing director | Read a one-page memo with the recommendation, money and risks |
| Finance | See PBG, EMD and payment exposure before the company commits |

## Value (sample assumptions; editable in the app's calculator)

| Lever | Assumption | Annual value |
|---|---|---|
| Screening time | 25 tenders/month, 6 h → 1 h each, ₹1,200/h | 1,500 hours, about ₹18 lakh |
| More bids | 12 extra bids/year at the 38% historic win rate, ₹6 Cr average order, 10% margin | about ₹2.7 Cr margin |
| Avoided disqualification | Fewer bids lost on missing documents or failed criteria | EMD and bid cost recovered (not modelled) |
| Better terms | Pre-bid queries on LD caps, liability and payment days | Lower penalty and working-capital exposure (not modelled) |
| Better pricing | Quote at the margin-maximising point rather than by habit | Depends on history; measured after 2 quarters |

## KPIs to track after go-live

- Tenders screened per BD person per month
- Share of bids that pass technical qualification
- Win rate by category, and win-model accuracy on new results
- Average days from tender release to bid/no-bid decision
- Pre-bid queries raised, and share accepted by authorities

## Rollout plan

| Phase | Weeks | Scope |
|---|---|---|
| Pilot | 1–4 | Load the real company profile and 2–3 years of bid history. Run BidPilot alongside the current process on every new tender. Compare decisions. |
| Tune | 5–8 | Adjust weights, synonyms and risk rules to the company's categories and clients. Add an internal LLM key or local model. |
| Integrate | 9–12 | Daily import from tender portals or an aggregator feed; push decisions to the CRM; email alerts for Pursue tenders and deadlines. |
| Scale | 13+ | Add the estimation team's cost sheets for true margin, a document library for auto-filling bid forms, and post-bid analysis of L1 prices to keep the model current. |

## Risks and controls

| Risk | Control |
|---|---|
| Wrong Gap leads to a wrongly skipped tender | Every Gap shows the clause and evidence; a person confirms before a no-bid |
| Model over-trusts a short history | Accuracy is shown next to the baseline; price band is a range, not a single number |
| Confidential tender data sent to an external model | Parsing and scoring run in the browser; AI is optional and can run on a local model |
| AI text with wrong facts | Prompts carry computed facts only; memos are labelled as drafts |
