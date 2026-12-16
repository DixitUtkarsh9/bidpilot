"""
Sample tenders for BidPilot. Every organisation, number and project here is invented.

  tenders/T1_Telecom_Masts_BDNL.pdf        telecom masts, PSU style NIT (PDF)      -> expected: Bid
  tenders/T2_Solar_BESS_NGECL.docx         solar + battery storage EPC (Word)        -> expected: No-bid as prime, consider consortium
  tenders/T3_EV_Chargers_ACUB.txt          EV chargers with 5-year O&M (plain text)  -> expected: Bid with conditions
  company-profile.json                     sample bidder profile used for eligibility checks

Run:  python3 samples/generate_samples.py
"""
import json
import os
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
from docx import Document

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "tenders")
os.makedirs(OUT, exist_ok=True)
ss = getSampleStyleSheet()
H1, H2, BODY = ss["Title"], ss["Heading2"], ss["BodyText"]

PROFILE = {
    "name": "Sample Infra Solutions Pvt Ltd",
    "note": "Sample profile for demonstration. Replace with your own figures.",
    "turnover": [
        {"fy": "2023-24", "amount": 384000000},
        {"fy": "2024-25", "amount": 462000000},
        {"fy": "2025-26", "amount": 529000000},
    ],
    "netWorth": 146000000,
    "msme": False,
    "startup": False,
    "localContentPct": 62,
    "certifications": ["ISO 9001:2015", "ISO 14001:2015", "ISO 45001:2018", "Electrical contractor licence (Haryana)"],
    "oemAuthorizations": ["EV charger OEM authorisation", "Online UPS OEM authorisation"],
    "states": ["Haryana", "Delhi", "Punjab", "Uttar Pradesh", "Rajasthan"],
    "capabilities": ["telecom tower", "ground based mast", "BTS installation", "FTTH", "optical fibre", "rooftop solar",
                     "solar EPC", "online UPS", "EV charger", "CCTV surveillance", "servo stabiliser"],
    "maxPaymentDays": 60,
    "maxPbgPct": 5,
    "targetMarginPct": 12,
    "experience": [
        {"title": "Supply and erection of 85 ground based masts for a telecom operator", "client": "Telecom operator", "value": 162000000, "year": 2024, "tags": ["telecom tower", "ground based mast"]},
        {"title": "Rooftop telecom poles and BTS installation at 400 sites", "client": "Tower company", "value": 89000000, "year": 2023, "tags": ["telecom tower", "BTS installation"]},
        {"title": "FTTH last-mile rollout for 12,000 homes", "client": "ISP", "value": 114000000, "year": 2025, "tags": ["FTTH", "optical fibre"]},
        {"title": "Turnkey 1.2 MWp rooftop solar for an industrial client", "client": "Private manufacturer", "value": 61000000, "year": 2025, "tags": ["rooftop solar", "solar EPC"]},
        {"title": "Ground-mounted 1.5 MWp solar power plant EPC", "client": "Independent power producer", "value": 95000000, "year": 2024, "tags": ["solar EPC"]},
        {"title": "Supply and installation of 40 EV chargers (30-60 kW)", "client": "Charge point operator", "value": 42000000, "year": 2025, "tags": ["EV charger"]},
        {"title": "EV charging hub with 18 DC fast chargers for a fleet operator", "client": "Fleet operator", "value": 40000000, "year": 2026, "tags": ["EV charger"]},
        {"title": "200 kVA online UPS systems for data centres", "client": "Data centre operator", "value": 51000000, "year": 2024, "tags": ["online UPS", "power electronics"]},
        {"title": "City surveillance with 600 CCTV cameras", "client": "Municipal body", "value": 73000000, "year": 2023, "tags": ["CCTV surveillance"]},
    ],
}


def bullet(text):
    return Paragraph("&bull; " + text, BODY)


def make_t1():
    doc = SimpleDocTemplate(os.path.join(OUT, "T1_Telecom_Masts_BDNL.pdf"), pagesize=A4,
                            leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm, bottomMargin=14 * mm)
    s = [Paragraph("Bharat Digital Networks Ltd (fictional)", H1),
         Paragraph("Northern Circle Office, Chandigarh", BODY),
         Paragraph("NOTICE INVITING TENDER (e-Tender)", H2),
         Paragraph("NIT No: BDNL/NC/GBM/2026-27/014 dated 10-12-2026", BODY),
         Paragraph("Name of work: Supply, erection, testing and commissioning of 120 Ground Based Masts (GBM) of 30 m height "
                   "with foundation in Northern Circle (Haryana, Punjab and Delhi).", BODY),
         Spacer(1, 6)]
    rows = [["Item", "Details"],
            ["Estimated cost", "Rs 18.50 Crore"],
            ["Earnest Money Deposit (EMD)", "Rs 37,00,000"],
            ["Tender fee", "Rs 10,000 (non-refundable)"],
            ["Pre-bid meeting", "23-12-2026 at 11:00 hrs"],
            ["Last date of bid submission", "08-01-2027 up to 15:00 hrs"],
            ["Technical bid opening", "09-01-2027 at 15:30 hrs"],
            ["Completion period", "9 months from date of work order"],
            ["Bid validity", "120 days from the last date of bid submission"]]
    t = Table(rows, colWidths=[70 * mm, 100 * mm])
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.grey), ("FONTSIZE", (0, 0), (-1, -1), 9),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dde6ee"))]))
    s += [t, Paragraph("1. Eligibility criteria", H2)]
    for x in [
        "1.1 Average annual turnover: The bidder shall have an average annual financial turnover during the last three financial years ending 31-03-2026 of at least 30% of the estimated cost.",
        "1.2 Experience: The bidder should have successfully completed similar works during the last seven years ending the previous day of the last date of submission of bids, as follows: three similar completed works each costing not less than 40% of the estimated cost; or two similar completed works each costing not less than 50% of the estimated cost; or one similar completed work costing not less than 80% of the estimated cost.",
        "1.3 Similar work means supply and erection of telecom towers or ground based masts.",
        "1.4 Net worth: The bidder shall have positive net worth as per the last audited financial year.",
        "1.5 The bidder shall possess a valid ISO 9001:2015 certificate.",
        "1.6 Only Class-I local suppliers (local content of 50% or more) under the Public Procurement (Make in India) policy are eligible to bid.",
    ]:
        s.append(Paragraph(x, BODY))
    s.append(Paragraph("2. Commercial terms", H2))
    for x in [
        "Performance Bank Guarantee: 5% of the contract value, valid till the end of the warranty period plus 60 days.",
        "Liquidated damages: 0.5% of the contract value per week of delay, subject to a maximum of 10% of the contract value.",
        "Payment terms: 70% on supply of material at site, 20% on erection and 10% on commissioning, released within 45 days of receipt of invoice.",
        "Warranty: 24 months from the date of commissioning.",
        "Prices shall be firm and no price variation shall be admissible.",
        "Micro and Small Enterprises registered with Udyam are exempted from payment of EMD and tender fee.",
    ]:
        s.append(bullet(x))
    s.append(Paragraph("3. Documents to be submitted", H2))
    for x in ["Audited balance sheets and profit and loss statements for FY 2023-24, 2024-25 and 2025-26",
              "CA certificate of annual turnover and net worth",
              "Work orders and completion certificates for similar works",
              "ISO 9001:2015 certificate",
              "Self-certificate of local content (Class-I local supplier)",
              "EMD in the form of bank guarantee or online payment, or Udyam certificate for exemption",
              "GST registration and PAN"]:
        s.append(bullet(x))
    doc.build(s)


def make_t2():
    d = Document()
    d.add_heading("Northern Green Energy Corporation Ltd (fictional)", 0)
    d.add_paragraph("Request for Proposal (RFP) No. NGECL/RE/BESS/2026/031")
    d.add_paragraph("Date of issue: 12-12-2026")
    d.add_paragraph("Name of work: Design, supply, installation, testing and commissioning of 2 MWp ground-mounted solar PV plant "
                    "with 4 MWh Battery Energy Storage System (BESS) at three 66 kV substations, including comprehensive "
                    "operation and maintenance for 5 years.")
    d.add_heading("Key information", 1)
    t = d.add_table(rows=1, cols=2)
    t.style = "Table Grid"
    t.rows[0].cells[0].text, t.rows[0].cells[1].text = "Particulars", "Details"
    for a, b in [("Estimated cost", "Rs 42.00 Crore including 5 years O&M"),
                 ("Bid security (EMD)", "Rs 84,00,000"),
                 ("Document fee", "Rs 25,000"),
                 ("Pre-bid meeting", "05-01-2027, 11:30 hrs"),
                 ("Bid due date", "20-01-2027, 14:00 hrs"),
                 ("Completion period", "12 months from the date of Letter of Award"),
                 ("Bid validity", "180 days")]:
        c = t.add_row().cells
        c[0].text, c[1].text = a, b
    d.add_heading("Section 2: Qualifying requirements", 1)
    for x in [
        "2.1 Financial: Average annual turnover of the bidder in the last three financial years shall not be less than Rs 21 Crore.",
        "2.2 Net worth of the bidder as on 31-03-2026 shall not be less than Rs 10 Crore.",
        "2.3 Technical: The bidder shall have executed similar works in the last seven years: three works each of value not less than 40% of the estimated cost, or two works each of value not less than 50% of the estimated cost, or one work of value not less than 80% of the estimated cost.",
        "2.4 Similar work means design, supply, installation and commissioning of solar PV power plant with battery energy storage system of at least 1 MWh.",
        "2.5 Solar PV modules shall be from the ALMM List-I of MNRE and cells from ALMM List-II.",
        "2.6 The bidder shall submit a Manufacturer's Authorization Form (MAF) from the BESS OEM.",
        "2.7 Bids from a consortium of maximum two members are allowed. The lead member shall meet the financial criteria and either member may meet the technical criteria.",
    ]:
        d.add_paragraph(x)
    d.add_heading("Section 3: Commercial conditions", 1)
    for x in [
        "Performance security: 10% of the contract price, valid till the end of the O&M period.",
        "Liquidated damages: 1% of the contract price per week of delay, up to a maximum of 10%.",
        "Payment: 80% against supply, 10% on commissioning and 10% after the first year of O&M; payments will be made within 90 days of certified invoices.",
        "Contract price shall be firm with no price variation, including for lithium-ion cells.",
        "The contractor shall indemnify the Corporation against all losses without limit.",
        "Guaranteed BESS round-trip efficiency of 85%; shortfall attracts a penalty of 0.5% of contract price per 1% shortfall.",
    ]:
        d.add_paragraph(x, style="List Bullet")
    d.add_heading("Section 4: Documents required", 1)
    for x in ["CA certified turnover and net worth statement",
              "Work orders and commissioning certificates of similar works",
              "Manufacturer's Authorization Form from the BESS OEM",
              "ALMM listing proof for modules and cells",
              "Consortium agreement (if applicable)",
              "Bid security"]:
        d.add_paragraph(x, style="List Bullet")
    d.save(os.path.join(OUT, "T2_Solar_BESS_NGECL.docx"))


def make_t3():
    txt = """ARAVALI CITY UTILITIES BOARD (fictional)
e-Procurement Cell

TENDER NOTICE No. ACUB/EV/2026/88   Date: 09-12-2026

Name of work: Supply, installation, commissioning and 5-year operation of 60 Nos DC fast EV chargers (60 kW, CCS2) at public parking sites in Aravali City.

Estimated cost: Rs 9.60 Crore
EMD: Rs 19,20,000 (MSEs exempted)
Tender fee: Rs 5,000
Pre-bid meeting: 18-12-2026 at 11:00 hrs (online)
Last date of submission of bids: 22-12-2026 till 17:00 hrs
Opening of technical bids: 23-12-2026 at 11:00 hrs
Completion period: 6 months for installation, followed by 5 years of operation and maintenance

ELIGIBILITY CRITERIA
a) Average annual turnover of last three financial years should be at least Rs 3.00 Crore.
b) The bidder must have completed during the last five years: three similar works each costing not less than 40% of the estimated cost, or two similar works each not less than 50% of the estimated cost, or one similar work not less than 80% of the estimated cost.
c) Similar work means supply and installation of EV chargers or power electronics equipment such as UPS or converters.
d) ISO 9001 certification is mandatory.
e) Authorization from the EV charger OEM is mandatory.
f) Chargers shall comply with BIS and CEA safety regulations; type test certificates to be submitted.

COMMERCIAL TERMS
- Performance security: 10% of contract value.
- Liquidated damages: 1% of contract value per week of delay.
- Payment: 60% after commissioning and 40% in equal quarterly instalments during the 5-year O&M period, released within 30 days of invoice.
- The contractor shall pay 12% of the gross charging revenue to the Board as revenue share.
- Uptime of each charger shall be at least 97% per month; penalty of Rs 5,000 per charger per day for lower uptime.
- Liability of the contractor under this contract shall be unlimited.
- The Board reserves the right to reject any or all bids without assigning any reason.

DOCUMENTS TO BE UPLOADED
- Turnover certificate from CA for the last three financial years
- Completion certificates of similar works
- ISO 9001 certificate
- OEM authorization letter
- BIS and type test certificates of the chargers
- EMD or MSE exemption certificate
"""
    with open(os.path.join(OUT, "T3_EV_Chargers_ACUB.txt"), "w", encoding="utf-8") as f:
        f.write(txt)


if __name__ == "__main__":
    make_t1()
    make_t2()
    make_t3()
    with open(os.path.join(HERE, "company-profile.json"), "w", encoding="utf-8") as f:
        json.dump(PROFILE, f, indent=2)
    print("written:", sorted(os.listdir(OUT)), "+ company-profile.json")


# ------------------------------------------------------------------ CSV data
import csv
import math
import random

OPEN_TENDERS = [
    # id, title, authority, category, state, value, due, expected_bidders
    ("BDNL/NC/GBM/2026-27/014", "Supply, erection and commissioning of 120 ground based masts (30 m)", "Bharat Digital Networks Ltd", "Telecom towers", "Haryana", 185000000, "2027-01-08"),
    ("NGECL/RE/BESS/2026/031", "2 MWp solar PV plant with 4 MWh BESS at 66 kV substations", "Northern Green Energy Corporation Ltd", "Solar + BESS", "Haryana", 420000000, "2027-01-20"),
    ("ACUB/EV/2026/88", "60 DC fast EV chargers with 5-year O&M at public parking", "Aravali City Utilities Board", "EV chargers", "Haryana", 96000000, "2026-12-22"),
    ("PTL/FTTH/26/112", "FTTH network rollout for 25,000 homes, Ludhiana cluster", "Punjab Telelink Ltd", "FTTH / OFC", "Punjab", 138000000, "2027-01-15"),
    ("DMC/SOL/RT/2026/45", "Rooftop solar 850 kWp on 40 municipal schools", "Delhi Metro Civic Body", "Rooftop solar", "Delhi", 41000000, "2027-01-04"),
    ("UPHL/CCTV/26/09", "City surveillance with 1,200 CCTV cameras and command centre", "UP Highways Ltd", "CCTV", "Uttar Pradesh", 228000000, "2027-01-28"),
    ("RJDC/UPS/2026/71", "Supply of 40 kVA online UPS for 60 district data centres", "Rajasthan Data Corp", "Online UPS", "Rajasthan", 33000000, "2026-12-30"),
    ("BDNL/NC/IBS/2026-27/021", "In-building solutions for 30 hospital sites", "Bharat Digital Networks Ltd", "Telecom towers", "Punjab", 64000000, "2027-01-12"),
    ("KSEB-X/SOL/2026/300", "50 MW solar park EPC with evacuation", "Southern Power Utility", "Solar EPC (utility)", "Kerala", 2350000000, "2027-02-10"),
    ("HRSRTC/EV/2026/14", "EV charging depots for 150 e-buses", "Haryana Roadways Transport Corp", "EV chargers", "Haryana", 318000000, "2027-01-25"),
    ("NHAI-X/HW/2026/550", "Four-laning of 42 km state highway", "State Highway Authority", "Road construction", "Haryana", 4800000000, "2027-01-30"),
    ("AIIMS-X/MED/26/77", "Supply of MRI and CT scanners", "Regional Medical Institute", "Medical equipment", "Delhi", 520000000, "2027-01-09"),
    ("PSEB-X/LED/2026/18", "Smart LED street lighting, 18,000 points with CCMS", "Punjab Municipal Infra Board", "Street lighting", "Punjab", 154000000, "2027-01-18"),
    ("TWR/OP/2026/903", "Ground based masts for 200 new sites (operator RFQ)", "Private tower company", "Telecom towers", "Uttar Pradesh", 296000000, "2027-01-06"),
    ("DJB-X/PUMP/2026/31", "Solar water pumps 7.5 HP, 400 nos", "State Agriculture Department", "Solar pumps", "Rajasthan", 112000000, "2027-01-22"),
    ("GAIL-X/UPS/26/5", "UPS and battery bank for compressor stations", "Gas pipeline PSU", "Online UPS", "Gujarat", 47000000, "2027-01-14"),
    ("CSC/IT/2026/40", "Development of citizen services mobile app", "e-Governance Society", "IT software", "Delhi", 26000000, "2027-01-11"),
    ("PTL/OFC/26/131", "Underground OFC laying 380 km", "Punjab Telelink Ltd", "FTTH / OFC", "Punjab", 205000000, "2027-02-02"),
    ("HPGCL-X/BESS/26/2", "20 MWh standalone BESS at thermal plant", "State Generation Company", "Solar + BESS", "Haryana", 980000000, "2027-02-15"),
    ("DMRC-X/CCTV/26/60", "CCTV upgrade at 45 metro stations", "Metro Rail Corp", "CCTV", "Delhi", 88000000, "2027-01-07"),
    ("MCG-X/EV/2026/22", "30 AC/DC public EV chargers on PPP basis", "Municipal Corporation", "EV chargers", "Haryana", 38000000, "2026-12-28"),
    ("NFR-X/TEL/26/8", "Railway telecom towers in North East", "Railway zone", "Telecom towers", "Assam", 142000000, "2027-01-19"),
    ("IOCL-X/SOL/26/41", "Rooftop solar 2 MWp at 120 retail outlets", "Oil marketing PSU", "Rooftop solar", "Uttar Pradesh", 96000000, "2027-01-27"),
    ("BSF-X/CIV/26/3", "Construction of border outpost buildings", "Paramilitary works", "Civil construction", "Rajasthan", 610000000, "2027-01-21"),
    ("HVPN-X/SS/26/17", "66 kV substation augmentation, 4 nos", "State Transmission Utility", "Substations", "Haryana", 268000000, "2027-02-05"),
]

CATS = {  # category -> (core fit 0..1, typical competitors)
    "Telecom towers": (1.0, 6), "FTTH / OFC": (0.9, 8), "Rooftop solar": (0.8, 10), "Solar EPC (utility)": (0.3, 12),
    "Solar + BESS": (0.4, 7), "EV chargers": (0.85, 6), "Online UPS": (0.8, 9), "CCTV": (0.7, 11), "Street lighting": (0.5, 9),
    "Solar pumps": (0.4, 14),
}
CLIENTS = ["PSU", "Government", "Private", "Telecom operator"]


def make_csvs():
    with open(os.path.join(HERE, "open-tenders.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Tender ID", "Title", "Authority", "Category", "State", "Estimated Value (INR)", "Bid Due Date", "Portal"])
        for t in OPEN_TENDERS:
            w.writerow(list(t) + ["Sample portal export"])

    rnd = random.Random(42)
    rows = []
    for i in range(72):
        cat = rnd.choice(list(CATS))
        fit, comp0 = CATS[cat]
        client = rnd.choices(CLIENTS, weights=[3, 3, 2, 2])[0]
        value = int(math.exp(rnd.uniform(math.log(2e7), math.log(4e8))) // 100000 * 100000)
        competitors = max(2, int(rnd.gauss(comp0, 2)))
        quote = round(rnd.uniform(0.86, 1.04), 3)
        l1 = round(min(quote, rnd.uniform(0.84, 0.98)), 3)
        # hidden truth: wins come from fit, fewer competitors, sharper quote, telecom/private clients, moderate size
        z = (-0.9 + 2.2 * fit - 0.17 * competitors - 11 * (quote - 0.92) + {"PSU": -0.2, "Government": -0.5, "Private": 0.4, "Telecom operator": 0.8}[client]
             - 0.5 * max(0, math.log(value / 1.5e8)) + rnd.gauss(0, 0.7))
        won = rnd.random() < 1 / (1 + math.exp(-z))
        if won:
            l1 = quote
        year = rnd.choice([2023, 2024, 2025, 2026])
        month = rnd.randint(1, 12 if year < 2026 else 11)
        rows.append([f"B{i + 1:03d}", f"{year}-{month:02d}-{rnd.randint(1, 28):02d}", cat, client, value, competitors,
                     quote, l1, "Won" if won else "Lost"])
    with open(os.path.join(HERE, "bid-history.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Bid ID", "Bid Date", "Category", "Client Type", "Tender Value (INR)", "Competitors", "Our Quote / Estimate", "L1 Quote / Estimate", "Result"])
        w.writerows(sorted(rows, key=lambda r: r[1]))
    print("won", sum(r[-1] == "Won" for r in rows), "of", len(rows))


make_csvs()
