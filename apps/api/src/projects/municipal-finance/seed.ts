import { readFileSync } from "node:fs";
import type { Row } from "../../db.ts";
import type { SeedContext } from "../types.ts";

/**
 * Real figures, not generated ones: the .tsv files in ./data are built from the
 * finance statistics of the cantons of Zurich, Ticino and Bern and from the Federal Tax
 * Administration (see data/build.py). Bump this after rebuilding them, so running
 * databases are reseeded.
 */
export const DATA_VERSION = "2026-12-07.3";

const CANTONS = [
  { code: "ZH", name: "Zürich", source: "Statistical Office of the Canton of Zurich, open government data" },
  { code: "TI", name: "Ticino", source: "Canton of Ticino, Sezione degli enti locali, Statistica finanziaria dei comuni" },
  { code: "BE", name: "Bern", source: "Canton of Bern, Finanzdirektion: Finanzstatistik der Gemeinden (FINSTA) and Finanzausgleich Vollzug" },
];

// The same key is the same concept in both cantons; names, notes and years differ.
const INDICATORS: Record<string, { key: string; name: string; name_local: string; unit: string; decimals: number; note: string }[]> = {
  ZH: [
    { key: "tax_rate", name: "Tax rate", name_local: "Steuerfuss", unit: "%", decimals: 0,
      note: "Municipal multiplier for natural persons, without church tax." },
    { key: "tax_rate_legal", name: "Tax rate, legal entities", name_local: "Steuerfuss juristische Personen", unit: "%", decimals: 2,
      note: "Municipal multiplier for companies, including the weighted church tax." },
    { key: "tax_capacity", name: "Tax capacity per head", name_local: "Steuerkraft pro Kopf", unit: "CHF", decimals: 0,
      note: "Tax revenue at a rate of 100%, per inhabitant." },
    { key: "net_assets", name: "Net assets per head", name_local: "Nettovermögen", unit: "CHF", decimals: 0,
      note: "Financial assets minus liabilities, per inhabitant. Negative means net debt." },
    { key: "gross_debt_share", name: "Gross debt share", name_local: "Bruttoverschuldungsanteil", unit: "%", decimals: 1,
      note: "Gross debt as a share of current revenue." },
    { key: "interest_burden", name: "Interest burden", name_local: "Zinsbelastungsanteil", unit: "%", decimals: 1,
      note: "Net interest as a share of current revenue. Negative means net interest income." },
    { key: "self_financing", name: "Self-financing ratio", name_local: "Selbstfinanzierungsgrad", unit: "%", decimals: 1,
      note: "Share of net investment paid from the municipality's own funds." },
  ],
  TI: [
    { key: "tax_rate", name: "Tax rate", name_local: "Moltiplicatore d'imposta", unit: "%", decimals: 0,
      note: "Municipal multiplier applied to the cantonal tax; from 2025 the one for natural persons." },
    { key: "tax_capacity", name: "Tax capacity per head", name_local: "Risorse fiscali pro capite", unit: "CHF", decimals: 0,
      note: "Fiscal resources per inhabitant. Published two years after the tax year." },
    { key: "net_assets", name: "Net assets per head", name_local: "Debito pubblico pro capite, segno invertito", unit: "CHF", decimals: 0,
      note: "Net public debt per inhabitant with the sign reversed, so negative means net debt. New accounting model (MCA2) from 2022." },
    { key: "gross_debt_share", name: "Gross debt share", name_local: "Quota di indebitamento lordo", unit: "%", decimals: 1,
      note: "Gross debt as a share of current revenue. Published until 2021 only." },
    { key: "interest_burden", name: "Interest burden", name_local: "Quota degli interessi", unit: "%", decimals: 1,
      note: "Interest as a share of current revenue. The definition changed with MCA2 in 2022." },
    { key: "self_financing", name: "Self-financing ratio", name_local: "Grado di autofinanziamento", unit: "%", decimals: 1,
      note: "Share of net investment paid from the municipality's own funds. Missing where there was no net investment." },
    { key: "equity_ratio", name: "Equity ratio", name_local: "Quota di capitale proprio", unit: "%", decimals: 1,
      note: "Equity as a share of the balance sheet total." },
    { key: "financial_strength", name: "Financial strength index", name_local: "Indice di forza finanziaria", unit: "index", decimals: 2,
      note: "The canton's index for fiscal equalisation, set for two years at a time; 100 is the cantonal average." },
  ],
  BE: [
    { key: "tax_rate", name: "Tax rate", name_local: "Steueranlage natürliche Personen", unit: "factor", decimals: 2,
      note: "Municipal multiplier of the simple tax for natural persons, written as a factor: 1.54 means 154%." },
    { key: "tax_rate_legal", name: "Tax rate, legal entities", name_local: "Steueranlage juristische Personen", unit: "factor", decimals: 2,
      note: "Municipal multiplier of the simple tax for companies, as a factor." },
    { key: "tax_capacity", name: "Tax capacity per head", name_local: "Harmonisierter Steuerertrag pro Kopf", unit: "CHF", decimals: 0,
      note: "Tax yield per inhabitant at a uniform rate, as used for the equalisation of that year: an average of the three years before." },
    { key: "net_assets", name: "Net assets per head", name_local: "Nettoschuld pro Einwohner, Vorzeichen umgekehrt", unit: "CHF", decimals: 0,
      note: "Net debt per inhabitant with the sign reversed, so negative means net debt." },
    { key: "gross_debt_share", name: "Gross debt share", name_local: "Bruttoverschuldungsanteil", unit: "%", decimals: 1,
      note: "Gross debt as a share of current revenue." },
    { key: "interest_burden", name: "Interest burden", name_local: "Zinsbelastungsanteil", unit: "%", decimals: 1,
      note: "Net interest as a share of current revenue. Negative means net interest income." },
    { key: "self_financing", name: "Self-financing ratio", name_local: "Selbstfinanzierungsgrad", unit: "%", decimals: 1,
      note: "Share of net investment paid from the municipality's own funds." },
    { key: "financial_strength", name: "Tax yield index", name_local: "Harmonisierter Steuerertragsindex (HEI)", unit: "index", decimals: 2,
      note: "Tax yield per head relative to the cantonal mean of 100, as used for the equalisation of that year." },
  ],
};

/** Reads ./data/<name>.tsv into one array of cells per line, without the header. */
function readTsv(name: string) {
  const [header, ...lines] = readFileSync(new URL(`./data/${name}.tsv`, import.meta.url), "utf8").trimEnd().split("\n");
  return { header: header.split("\t"), rows: lines.map((line) => line.split("\t")) };
}

export async function seed({ insert }: SeedContext) {
  // --- Cantons: finance indicators per municipality and year ---
  await insert("cantons", CANTONS.map((canton, position) => ({ ...canton, position })));
  await insert(
    "municipalities",
    readTsv("municipalities").rows.map(([canton, bfs, name, district, region, population, population_year]) => ({
      bfs, canton, name, district, region, population, population_year,
    })),
  );

  const values: Row[] = [];
  const cantonValues: Row[] = [];
  const years = new Map<string, { first: number; last: number }>();
  for (const [canton, indicator, bfs, year, value] of readTsv("indicator_values").rows) {
    const row = { canton, indicator, year, value };
    // bfs 0 is the canton as a whole.
    if (bfs === "0") {
      cantonValues.push(row);
      continue;
    }
    values.push({ ...row, bfs });
    const id = `${canton}/${indicator}`;
    const range = years.get(id) ?? { first: Infinity, last: -Infinity };
    years.set(id, { first: Math.min(range.first, +year), last: Math.max(range.last, +year) });
  }
  await insert(
    "indicators",
    Object.entries(INDICATORS).flatMap(([canton, indicators]) =>
      indicators.map((indicator, position) => ({
        canton,
        ...indicator,
        position,
        first_year: years.get(`${canton}/${indicator.key}`)!.first,
        last_year: years.get(`${canton}/${indicator.key}`)!.last,
      })),
    ),
  );
  await insert("indicator_values", values);
  await insert("canton_values", cantonValues);

  // --- Switzerland ---
  await insert(
    "ch_municipalities",
    readTsv("ch_municipalities").rows.map(([bfs, canton, name]) => ({ bfs, canton, name })),
  );

  // One line per household profile and municipality, one column per income level.
  const burden = readTsv("ch_tax_burden_2018");
  const incomes = burden.header.slice(2);
  await insert(
    "ch_tax_burden",
    burden.rows.flatMap(([profile, bfs, ...cells]) =>
      cells.map((burden_pct, i) => ({ profile, income: incomes[i], bfs, burden_pct })),
    ),
  );
  await insert(
    "ch_federal_tax",
    readTsv("ch_federal_tax_2018").rows.flatMap(([profile, ...cells]) =>
      cells.map((burden_pct, i) => ({ profile, income: incomes[i], burden_pct })),
    ),
  );
}
