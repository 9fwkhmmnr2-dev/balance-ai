export type ComparatorShop = "Carrefour" | "Jumbo" | "ChangoMás" | "Día";

export type ComparatorPriceRow = {
  date: string;
  shop: ComparatorShop;
  skuId: string;
  ean: string | null;
  name: string;
  brand: string;
  unit: string;
  unitMultiplier: number | null;
  price: number;
};

export type ExactProduct = {
  ean: string;
  name: string;
  brand: string;
  rows: ComparatorPriceRow[];
  prices: Partial<Record<ComparatorShop, ComparatorPriceRow>>;
  ambiguousShops: ComparatorShop[];
};

export type SimilarProduct = ComparatorPriceRow & { score: number };

export type ComparatorDataset = {
  rows: ComparatorPriceRow[];
  products: ExactProduct[];
  sourceDate: string;
  totalRows: number;
  eligibleRows: number;
  excludedCoto: number;
  excludedUnavailableOrInvalid: number;
  missingOrInvalidEan: number;
  duplicateEanGroups: number;
};

const shops: ComparatorShop[] = ["Carrefour", "Jumbo", "ChangoMás", "Día"];

function normalizeText(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es").replace(/[^a-z0-9]+/g, " ").trim();
}

function parseCsv(text: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else field += char;
    } else if (char === '"' && field.length === 0) quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field.replace(/\r$/, ""));
      if (row.some((cell) => cell.trim() !== "")) records.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (quoted) throw new Error("El CSV tiene una celda con comillas sin cerrar.");
  if (field.length > 0 || row.length > 0) {
    row.push(field.replace(/\r$/, ""));
    if (row.some((cell) => cell.trim() !== "")) records.push(row);
  }
  return records;
}

export function isValidGtin(value: string) {
  const code = value.trim();
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = [...code].map(Number);
  const checkDigit = digits.pop();
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === checkDigit;
}

function normalizeShop(value: string): ComparatorShop | null {
  const normalized = normalizeText(value);
  if (normalized === "carrefour") return "Carrefour";
  if (normalized === "jumbo") return "Jumbo";
  if (normalized === "changomas") return "ChangoMás";
  if (normalized === "dia") return "Día";
  return null;
}

function finiteNumber(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseLaCanastaCsv(text: string): ComparatorDataset {
  const records = parseCsv(text);
  if (records.length < 2) throw new Error("El archivo no contiene precios.");
  if (records.length > 100_001) throw new Error("El archivo supera el límite de 100.000 registros para esta beta.");
  const headers = records[0].map((header) => header.trim().replace(/^\uFEFF/, ""));
  const required = ["date", "shop", "sku_id", "ean", "name", "brand", "unit", "unit_multiplier", "price", "available"];
  const missing = required.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error("Faltan columnas obligatorias: " + missing.join(", "));
  const positions = Object.fromEntries(headers.map((header, index) => [header, index])) as Record<string, number>;
  const get = (record: string[], key: string) => record[positions[key]] ?? "";

  const parsedRows: ComparatorPriceRow[] = [];
  let excludedCoto = 0;
  let excludedUnavailableOrInvalid = 0;
  let missingOrInvalidEan = 0;
  const sourceDates = new Set<string>();
  const duplicateCounts = new Map<string, number>();

  for (let index = 1; index < records.length; index += 1) {
    const record = records[index];
    if (record.length !== headers.length) throw new Error("La fila " + (index + 1) + " tiene una cantidad de columnas inesperada.");
    const sourceDate = get(record, "date").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
      throw new Error("La fila " + (index + 1) + " no contiene una fecha válida.");
    }
    sourceDates.add(sourceDate);

    const rawShop = get(record, "shop");
    if (normalizeText(rawShop) === "coto") {
      excludedCoto += 1;
      continue;
    }
    const shop = normalizeShop(rawShop);
    if (!shop) continue;

    const availableValue = get(record, "available").trim().toLowerCase();
    if (availableValue !== "true" && availableValue !== "false") {
      throw new Error("La fila " + (index + 1) + " tiene un valor de disponibilidad inválido.");
    }
    const available = availableValue === "true";
    const price = finiteNumber(get(record, "price"));
    if (!available || price === null || price <= 0) {
      excludedUnavailableOrInvalid += 1;
      continue;
    }

    const rawEan = get(record, "ean").trim();
    const ean = isValidGtin(rawEan) ? rawEan : null;
    if (!ean) missingOrInvalidEan += 1;
    const row: ComparatorPriceRow = {
      date: sourceDate,
      shop,
      skuId: get(record, "sku_id").trim(),
      ean,
      name: get(record, "name").trim(),
      brand: get(record, "brand").trim(),
      unit: get(record, "unit").trim(),
      unitMultiplier: finiteNumber(get(record, "unit_multiplier")),
      price,
    };
    parsedRows.push(row);
    if (ean) {
      const key = shop + "|" + ean;
      duplicateCounts.set(key, (duplicateCounts.get(key) ?? 0) + 1);
    }
  }

  const productMap = new Map<string, ComparatorPriceRow[]>();
  for (const row of parsedRows) {
    if (!row.ean) continue;
    const current = productMap.get(row.ean) ?? [];
    current.push(row);
    productMap.set(row.ean, current);
  }

  const products: ExactProduct[] = [...productMap.entries()].map(([ean, rowsForEan]) => {
    const prices: Partial<Record<ComparatorShop, ComparatorPriceRow>> = {};
    const ambiguousShops: ComparatorShop[] = [];
    for (const shop of shops) {
      const shopRows = rowsForEan.filter((row) => row.shop === shop);
      if (shopRows.length > 1) ambiguousShops.push(shop);
      else if (shopRows.length === 1) prices[shop] = shopRows[0];
    }
    const primary = rowsForEan[0];
    return { ean, name: primary.name, brand: primary.brand, rows: rowsForEan, prices, ambiguousShops };
  }).filter((item) => Object.keys(item.prices).length > 0);

  const dates = [...sourceDates].sort();
  if (dates.length !== 1) {
    throw new Error("El archivo debe contener una sola fecha de precios. Descargá el CSV diario más reciente.");
  }
  return {
    rows: parsedRows,
    products,
    sourceDate: dates.at(-1) ?? "",
    totalRows: records.length - 1,
    eligibleRows: parsedRows.length,
    excludedCoto,
    excludedUnavailableOrInvalid,
    missingOrInvalidEan,
    duplicateEanGroups: [...duplicateCounts.values()].filter((count) => count > 1).length,
  };
}

function scoreText(query: string, name: string, brand: string) {
  const normalizedQuery = normalizeText(query);
  if (!normalizedQuery || /^\d{8,14}$/.test(normalizedQuery)) return 0;
  const tokens = normalizedQuery.split(/\s+/).filter((token) => token.length > 1);
  const searchable = normalizeText(name + " " + brand);
  const matched = tokens.filter((token) => searchable.includes(token)).length;
  if (!matched) return 0;
  const coverage = matched / Math.max(tokens.length, 1);
  return coverage + (searchable.includes(normalizedQuery) ? 0.5 : 0);
}

export function searchExactProducts(products: ExactProduct[], query: string, limit = 12) {
  const trimmed = query.trim();
  if (/^\d{8,14}$/.test(trimmed)) return products.filter((item) => item.ean === trimmed).slice(0, limit);
  return products
    .map((item) => ({ item, score: scoreText(trimmed, item.name, item.brand) }))
    .filter((entry) => entry.score >= 0.5)
    .sort((a, b) => b.score - a.score
      || Object.keys(b.item.prices).length - Object.keys(a.item.prices).length
      || Math.min(...Object.values(a.item.prices).map((row) => row!.price)) - Math.min(...Object.values(b.item.prices).map((row) => row!.price)))
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function searchSimilarProducts(rows: ComparatorPriceRow[], query: string, limit = 8): SimilarProduct[] {
  if (/^\d{8,14}$/.test(query.trim())) return [];
  return rows
    .filter((row) => !row.ean)
    .map((row) => ({ ...row, score: scoreText(query, row.name, row.brand) }))
    .filter((row) => row.score >= 0.5)
    .sort((a, b) => b.score - a.score || a.price - b.price)
    .slice(0, limit);
}
