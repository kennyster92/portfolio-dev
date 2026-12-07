#!/usr/bin/env python3
"""Rebuilds the .tsv files in this folder from the official sources.

    python3 build.py [cache-dir]

Downloads are kept in cache-dir (default: ./.cache) and reused on the next run.
Needs openpyxl (.xlsx) and xlrd (.xls). After a rebuild, bump DATA_VERSION in
../seed.ts so running databases are reseeded.

Sources
- Canton of Zurich: Statistical Office, open government data ("open use", source
  must be named): municipal indicators, tax rates, district assignment.
- Canton of Ticino: Sezione degli enti locali, "Statistica finanziaria dei comuni",
  one workbook per year with a table per topic, plus its population series.
- Canton of Bern: Finanzverwaltung, "Finanzausgleich Vollzug" workbooks (tax yield
  per head and its index), and the FINSTA report tool of the Finanzdirektion
  (tax rates and the HRM2 key figures), through its own Excel export.
- Federal Statistical Office: official register of municipalities, for district
  names and for the municipality numbers the Ticino workbooks lack.
- Federal Tax Administration (ESTV): "Steuerbelastung in den Gemeinden 2018", the
  last year published as a spreadsheet; later years exist only in its calculator.
"""
import csv
import re
import sys
import time
import unicodedata
import urllib.parse
import http.cookiejar
import json
import urllib.request
from pathlib import Path

HERE = Path(__file__).parent
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / ".cache"

ZH = "https://www.web.statistik.zh.ch/ogd/data"
SOURCES = {
    "stf.csv": f"{ZH}/steuerfuesse/kanton_zuerich_stf_timeseries.csv",
    "zh_zuweisung.csv": "https://daten.statistik.zh.ch/ogd/daten/ressourcen/KTZH_00003082_00006563.csv",
    "zh_133.csv": f"{ZH}/KANTON_ZUERICH_133.csv",
    "estv2018.xlsx": "https://www.estv.admin.ch/dam/de/sd-web/u8ENqfdNX1ci/statistik-belastung-gden-2018-de.xlsx",
}
# Indicator key -> id in the Zurich indicator catalogue (KANTON_ZUERICH_<id>.csv).
ZH_INDICATORS = {
    "tax_capacity": 378,
    "net_assets": 431,
    "gross_debt_share": 413,
    "interest_burden": 435,
    "self_financing": 434,
}
for ind_id in ZH_INDICATORS.values():
    SOURCES[f"zh_{ind_id}.csv"] = f"{ZH}/KANTON_ZUERICH_{ind_id}.csv"

TI = "https://www4.ti.ch/fileadmin/DI/DI_DI/SEL/Comuni/DatiFinanziari"
TI_YEARS = range(2012, 2025)
# The yearly annex; two file names break the pattern.
TI_NAMES = {2013: "2013-allegato_01.xls", 2020: "2020-_allegato.xls", 2023: "2023-allegato.xlsx", 2024: "2024-allegato.xlsx"}
for year in TI_YEARS:
    name = TI_NAMES.get(year, f"{year}-allegato.xls")
    SOURCES[f"ti/{year}-allegato.{name.rsplit('.', 1)[1]}"] = f"{TI}/StatisticaFinanziaria/{name}"
SOURCES["ti/Popolazione.xlsx"] = f"{TI}/Popolazione.xlsx"
SOURCES["ti/serieIFF.xlsx"] = f"{TI}/serieIFF.xlsx"
BE_VOLLZUG = range(2012, 2027)
for year in BE_VOLLZUG:
    SOURCES[f"be/vollzug_{year}.xlsx"] = (
        "https://www.fin.be.ch/content/dam/fin/dokumente/de/finanzverwaltung/finanzausgleich/"
        f"zahlen-und-daten/Finanzausgleich_Vollzug_{year}.xlsx"
    )
# FINSTA shows one key figure for all municipalities, for the chosen year and the four before it.
FINSTA = "http://finsta4.apps.be.ch"
FINSTA_YEARS = range(2016, 2025)
# Key figure id in the report -> indicator, factor.
FINSTA_KPIS = {3: ("gross_debt_share", 1), 6: ("net_assets", -1), 9: ("self_financing", 1), 5: ("interest_burden", 1)}
SOURCES["bfs_communes.csv"] = "https://www.agvchapp.bfs.admin.ch/api/communes/snapshot?date=01-01-2025"

# Sheet in the ESTV workbook -> profile key.
PROFILES = {"Ledig": "single", "VOK": "married", "VMK": "married_2_children", "DOPMK": "dual_income_2_children"}
CANTON = "Zürich - ganzer Kanton"


def fetch(name):
    path = CACHE / name
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print("downloading", SOURCES[name])
        with urllib.request.urlopen(SOURCES[name], timeout=120) as res:
            path.write_bytes(res.read())
    return path


def fetch_finsta(kpi, year):
    """The 'Kennzahlen HRM2' report as the workbook its Export menu offers."""
    path = CACHE / f"be/finsta_k{kpi}_{year}.xlsx"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        print("downloading FINSTA key figure", kpi, year)
        opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        viewer = opener.open(
            f"{FINSTA}/report/", timeout=60
        ).read().decode("utf-8", "replace")
        base = re.search(r'"(http://[^"]+/Pages/ReportViewer\.aspx\?%2fReports_BE%2f)"', viewer).group(1)
        page = opener.open(
            f"{base}KPI_HRM2_DE&rs:Command=Render&rc:Parameters=false&Buchjahr={year}"
            f"&Absolut_Relativ=1&KPI={kpi}&rs:ParameterLanguage=de-CH",
            timeout=120,
        ).read().decode("utf-8", "replace")
        export = json.loads('"' + re.search(r'"ExportUrlBase":"([^"]+)"', page).group(1) + '"')
        path.write_bytes(opener.open(urllib.parse.urljoin(FINSTA, export) + "EXCELOPENXML", timeout=120).read())
        time.sleep(1)
    return path


def read_csv(name):
    with open(fetch(name), encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def write_tsv(name, header, rows):
    with open(HERE / name, "w", encoding="utf-8", newline="\n") as f:
        f.write("\t".join(header) + "\n")
        for row in rows:
            f.write("\t".join(str(v) for v in row) + "\n")
    print(f"{name}: {len(rows)} rows")


def num(text):
    value = float(text)
    return int(value) if value == int(value) else value


def build_zurich():
    assigned = read_csv("zh_zuweisung.csv")
    current = {int(r["gemeinde_code"]) for r in assigned}

    population = {}
    for r in read_csv("zh_133.csv"):
        bfs, year = int(r["BFS_NR"]), int(r["INDIKATOR_JAHR"])
        if bfs in current and year >= population.get(bfs, (0, 0))[0]:
            population[bfs] = (year, int(float(r["INDIKATOR_VALUE"])))
    municipalities = [
        ("ZH", r["gemeinde_code"], r["gemeinde_name"], r["bezirk_name"], r["raumplanungsregion_name"],
         population[int(r["gemeinde_code"])][1], population[int(r["gemeinde_code"])][0])
        for r in assigned
    ]

    # bfs 0 is the canton as a whole; municipalities that have since merged are dropped.
    values = []
    for r in read_csv("stf.csv"):
        bfs = int(r["BFSNR"])
        if bfs in current:
            values.append(("ZH", "tax_rate", bfs, r["YEAR"], num(r["STF_O_KIRCHE1"])))
            values.append(("ZH", "tax_rate_legal", bfs, r["YEAR"], num(r["JUR_PERS"])))
    for key, ind_id in ZH_INDICATORS.items():
        for r in read_csv(f"zh_{ind_id}.csv"):
            bfs = int(r["BFS_NR"])
            if bfs in current or r["GEBIET_NAME"] == CANTON:
                values.append(("ZH", key, bfs, r["INDIKATOR_JAHR"], num(r["INDIKATOR_VALUE"])))
    return municipalities, values


def norm(name):
    """'Acquarossa [*]', 'ACQUAROSSA ' and 'Acquarossa' all become ACQUAROSSA."""
    name = re.sub(r"\[\*\]|\(ante.*", "", str(name))
    name = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().upper()
    return re.sub(r"[^A-Z]", "", name)


def sheets(path):
    """Every sheet of an .xls or .xlsx workbook as a list of rows."""
    if path.suffix == ".xlsx":
        import openpyxl

        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
        return [[list(r) for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets]
    import xlrd

    wb = xlrd.open_workbook(path)
    return [[[None if c == "" else c for c in ws.row_values(i)] for i in range(ws.nrows)] for ws in wb.sheets()]


is_num = lambda c: isinstance(c, (int, float)) and not isinstance(c, bool)

# Column header (hyphens and spaces removed, lower case) -> indicator, factor.
# Ratios are stored as percentages; debt per head becomes negative net assets.
TI_COLUMNS = [
    (r"^moltiplicator", "tax_rate", 1),
    (r"^risorsefiscali", "tax_capacity", 1),
    (r"^gradod?i?autofinanziamento", "self_financing", 100),
    (r"^quota(dellespeseper)?interessi", "interest_burden", 100),
    (r"^(debitopubblico|dp).*(procapite|perabitante)", "net_assets", -1),
    (r"^quotadicapitaleproprio|^quotacapitaleproprio", "equity_ratio", 100),
    (r"^quotadiindebitamentolordo", "gross_debt_share", 100),
]


def build_ticino():
    with open(fetch("bfs_communes.csv"), encoding="utf-8-sig", newline="") as f:
        register = list(csv.DictReader(f))
    canton = next(r for r in register if r["Level"] == "1" and r["ShortName"] == "TI")
    districts = {r["HistoricalCode"]: r["ShortName"] for r in register if r["Level"] == "2" and r["Parent"] == canton["HistoricalCode"]}
    communes = {norm(r["Name"]): r for r in register if r["Level"] == "3" and r["Parent"] in districts}

    regions = {}
    for row in sheets(fetch("ti/Popolazione.xlsx"))[0][1:]:
        if row[3]:
            regions[norm(row[3])] = row[1]

    values, population = [], {}
    for year in TI_YEARS:
        path = next(fetch(name) for name in SOURCES if name.startswith(f"ti/{year}-allegato"))
        for rows in sheets(path):
            title = str(rows[0][0] or "") if rows and rows[0] else ""
            if not re.match(r"Tabella \d+ (Alcuni valori indicativi|Indicatori finanziari),? ", title):
                continue
            columns = {}
            for row in rows[1:]:
                cells = row[1:]
                if not any(is_num(c) for c in cells):
                    # A header line; the 2021 and 2022 tables restart with new columns halfway.
                    found = {}
                    for i, cell in enumerate(cells, 1):
                        text = re.sub(r"[-\s]", "", str(cell or "")).lower()
                        stated = re.search(r"(20\d\d)", str(cell or ""))
                        if text.startswith("popolazione"):
                            found[i] = ("population", 1, year)
                        for pattern, key, factor in TI_COLUMNS:
                            if re.match(pattern, text):
                                found[i] = (key, factor, int(stated.group(1)) if stated else year)
                    if len(found) >= 2:
                        columns = found
                    continue
                commune = communes.get(norm(row[0])) if isinstance(row[0], str) else None
                if not commune:
                    continue  # totals, medians, footnotes and municipalities that have since merged
                bfs = int(commune["BfsCode"])
                for i, (key, factor, value_year) in columns.items():
                    if i < len(row) and is_num(row[i]):
                        if key == "population":
                            if value_year >= population.get(bfs, (0, 0))[0]:
                                population[bfs] = (value_year, int(row[i]))
                        else:
                            values.append(("TI", key, bfs, value_year, num(round(row[i] * factor, 2))))

    # The financial strength index is set for two years at a time: "IFF 23-24".
    strength = sheets(fetch("ti/serieIFF.xlsx"))[0]
    for row in strength[1:]:
        commune = communes.get(norm(row[1]))
        for header, cell in zip(strength[0], row):
            period = re.match(r"IFF\s+(\d\d)-\d\d$", str(header or ""))
            if commune and period and is_num(cell) and 11 <= int(period.group(1)) <= 25:
                for year in (2000 + int(period.group(1)), 2001 + int(period.group(1))):
                    values.append(("TI", "financial_strength", int(commune["BfsCode"]), year, num(round(cell, 2))))

    unique = {(v[1], v[2], v[3]): v for v in values}
    municipalities = [
        ("TI", r["BfsCode"], r["Name"], districts[r["Parent"]], regions.get(key, districts[r["Parent"]]),
         population[int(r["BfsCode"])][1], population[int(r["BfsCode"])][0])
        for key, r in sorted(communes.items(), key=lambda kv: kv[1]["Name"])
    ]
    return municipalities, sorted(unique.values())


def build_bern():
    with open(fetch("bfs_communes.csv"), encoding="utf-8-sig", newline="") as f:
        register = list(csv.DictReader(f))
    canton = next(r for r in register if r["Level"] == "1" and r["ShortName"] == "BE")
    districts = {r["HistoricalCode"]: r["ShortName"] for r in register if r["Level"] == "2" and r["Parent"] == canton["HistoricalCode"]}
    communes = {int(r["BfsCode"]): r for r in register if r["Level"] == "3" and r["Parent"] in districts}

    values, population = {}, {}

    def put(key, bfs, year, value):
        if bfs in communes and is_num(value):
            values[(key, bfs, int(year))] = ("BE", key, bfs, int(year), num(round(value, 2)))

    # Equalisation workbooks: one per year, based on the average of the three years before.
    for year in BE_VOLLZUG:
        rows = sheets(fetch(f"be/vollzug_{year}.xlsx"))[0]
        header = {}
        for row in rows[:2]:
            for i, cell in enumerate(row):
                if cell is not None:
                    header[i] = header.get(i, "") + re.sub(r"[-\s]", "", str(cell)).lower()
        per_head = next(i for i, h in header.items() if h.startswith("harm.steuerertragprokopf"))
        index = next(i for i, h in header.items() if h.startswith("harm.steuerertragsindex"))
        for row in rows[2:]:
            if is_num(row[0]) and isinstance(row[3], str):
                put("tax_capacity", int(row[0]), year, row[per_head])
                put("financial_strength", int(row[0]), year, row[index])

    # FINSTA: the gross debt report of every year also carries that year's tax rates.
    for kpi, (key, factor) in FINSTA_KPIS.items():
        for year in FINSTA_YEARS if kpi == 3 else (2020, 2024):
            rows = sheets(fetch_finsta(kpi, year))[0]
            top = next(i for i, row in enumerate(rows) if row and str(row[0] or "").startswith("BFS"))
            year_columns = {i: int(c) for i, c in enumerate(rows[top - 1]) if re.fullmatch(r"20\d\d", str(c or ""))}
            names = {i: re.sub(r"\s+", " ", str(c)) for i, c in enumerate(rows[top]) if c is not None}
            residents = next(i for i, n in names.items() if n.startswith("mittlere WB"))
            natural = next(i for i, n in names.items() if n.startswith("Steueranlage nat"))
            legal = next(i for i, n in names.items() if n.startswith("Steueranlage jur"))
            for row in rows[top + 1 :]:
                # Municipalities that have merged stay listed with zero residents.
                if not row or not is_num(row[0]) or not row[residents]:
                    continue
                bfs = int(row[0])
                if kpi == 3:
                    put("tax_rate", bfs, year, row[natural])
                    put("tax_rate_legal", bfs, year, row[legal])
                    if bfs in communes and year >= population.get(bfs, (0, 0))[0]:
                        population[bfs] = (year, int(row[residents]))
                for i, value_year in year_columns.items():
                    if i < len(row) and is_num(row[i]):
                        put(key, bfs, value_year, row[i] * factor)

    municipalities = [
        ("BE", bfs, r["Name"], districts[r["Parent"]], districts[r["Parent"]], population[bfs][1], population[bfs][0])
        for bfs, r in sorted(communes.items(), key=lambda kv: kv[1]["Name"])
        if bfs in population
    ]
    listed = {m[1] for m in municipalities}
    return municipalities, sorted(v for v in values.values() if v[2] in listed)


def build_switzerland():
    import openpyxl

    wb = openpyxl.load_workbook(fetch("estv2018.xlsx"), read_only=True, data_only=True)
    municipalities, burden, federal, incomes = {}, [], [], None
    for sheet, profile in PROFILES.items():
        rows = list(wb[sheet].iter_rows(values_only=True))
        sheet_incomes = [int(c) for c in rows[4] if c is not None]
        incomes = incomes or sheet_incomes
        assert sheet_incomes == incomes, sheet
        for row in rows[6:]:
            cells = [round(float(c), 3) for c in row[3 : 3 + len(incomes)]] if row[0] else None
            if row[0] == "DBSt":
                federal.append((profile, *cells))
            elif row[0] and row[1] is not None and row[2]:
                municipalities[int(row[1])] = (int(row[1]), row[0], str(row[2]).strip())
                burden.append((profile, int(row[1]), *cells))
    header = [str(i) for i in incomes]
    write_tsv("ch_municipalities.tsv", ["bfs", "canton", "name"], sorted(municipalities.values()))
    write_tsv("ch_tax_burden_2018.tsv", ["profile", "bfs", *header], burden)
    write_tsv("ch_federal_tax_2018.tsv", ["profile", *header], federal)


if __name__ == "__main__":
    zh_municipalities, zh_values = build_zurich()
    ti_municipalities, ti_values = build_ticino()
    be_municipalities, be_values = build_bern()
    write_tsv(
        "municipalities.tsv",
        ["canton", "bfs", "name", "district", "region", "population", "population_year"],
        zh_municipalities + ti_municipalities + be_municipalities,
    )
    write_tsv("indicator_values.tsv", ["canton", "indicator", "bfs", "year", "value"], zh_values + ti_values + be_values)
    build_switzerland()
