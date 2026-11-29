#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) throw new Error('Falta el valor de ' + key);
    args[key.slice(2)] = value;
    i += 1;
  }
  return args;
}

function parseCsv(text, requiredHeaders = []) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.length === 0) quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('CSV inválido: comillas sin cerrar');
  if (field.length || row.length) {
    row.push(field.replace(/\r$/, ''));
    if (row.some((cell) => cell !== '')) rows.push(row);
  }
  if (rows.length < 2) throw new Error('CSV vacío o sin registros');
  const headers = rows[0].map((header) => header.trim().replace(/^\uFEFF/, ''));
  const missing = requiredHeaders.filter((header) => !headers.includes(header));
  if (missing.length) throw new Error('Faltan columnas obligatorias: ' + missing.join(', '));
  return rows.slice(1).map((cells, index) => {
    if (cells.length !== headers.length) {
      throw new Error('Fila ' + (index + 2) + ': se esperaban ' + headers.length + ' columnas y llegaron ' + cells.length);
    }
    return Object.fromEntries(headers.map((header, column) => [header, cells[column]]));
  });
}

function readCsv(filePath, requiredHeaders = []) {
  const raw = fs.readFileSync(filePath);
  const content = filePath.endsWith('.gz') ? zlib.gunzipSync(raw).toString('utf8') : raw.toString('utf8');
  return parseCsv(content, requiredHeaders);
}

function parseJson(value) {
  if (!value) return {};
  try { return JSON.parse(value); } catch { return {}; }
}

function isValidGtin(value) {
  const code = String(value ?? '').trim();
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = [...code].map(Number);
  const checkDigit = digits.pop();
  const sum = digits.reverse().reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === checkDigit;
}

function finiteNumber(value) {
  if (value === '' || value == null) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function summarize(rows, indexRows) {
  const shops = {};
  const duplicateGroups = new Map();
  const eanSourceCounts = { column: 0, cotoExtra: 0, missing: 0 };
  let validGtinCount = 0;
  let invalidGtinCount = 0;
  let availableRows = 0;
  let unavailableRows = 0;
  let positivePriceRows = 0;
  let invalidPriceRows = 0;
  let cotoNestedStoreMaps = 0;
  let cotoNestedStoreEntries = 0;
  let cotoNestedEanCount = 0;
  let malformedExtraCount = 0;
  const units = {};
  const normalized = [];

  for (const row of rows) {
    const shop = row.shop || 'unknown';
    const extra = parseJson(row.extra);
    if (row.extra && Object.keys(extra).length === 0) malformedExtraCount += 1;
    if (!shops[shop]) shops[shop] = { rows: 0, available: 0, unavailable: 0, validPositivePrice: 0, invalidPrice: 0, eanPresent: 0, eanValid: 0, eanInvalid: 0 };
    const shopStats = shops[shop];
    shopStats.rows += 1;

    let ean = String(row.ean || '').trim();
    let eanSource = 'column';
    if (ean) {
      eanSourceCounts.column += 1;
    } else if (shop === 'Coto' && extra.product_main_ean != null && String(extra.product_main_ean).trim()) {
      ean = String(extra.product_main_ean).trim();
      eanSource = 'coto_extra';
      eanSourceCounts.cotoExtra += 1;
      cotoNestedEanCount += 1;
    } else {
      eanSource = 'missing';
      eanSourceCounts.missing += 1;
    }

    const eanValid = ean ? isValidGtin(ean) : false;
    if (ean) {
      shopStats.eanPresent += 1;
      if (eanValid) { validGtinCount += 1; shopStats.eanValid += 1; }
      else { invalidGtinCount += 1; shopStats.eanInvalid += 1; }
      const duplicateKey = shop + '\u0000' + ean;
      duplicateGroups.set(duplicateKey, (duplicateGroups.get(duplicateKey) || 0) + 1);
    }

    const price = finiteNumber(row.price);
    const availabilityValue = String(row.available || '').toLowerCase();
    if (availabilityValue !== 'true' && availabilityValue !== 'false') throw new Error('Valor available inválido para SKU ' + row.sku_id + ': ' + row.available);
    const available = availabilityValue === 'true';
    if (available) { availableRows += 1; shopStats.available += 1; }
    else { unavailableRows += 1; shopStats.unavailable += 1; }
    if (price != null && price > 0) { positivePriceRows += 1; }
    else { invalidPriceRows += 1; shopStats.invalidPrice += 1; }
    if (available && price != null && price > 0) shopStats.validPositivePrice += 1;

    const unit = String(row.unit || '').trim();
    units[unit || '(sin unidad)'] = (units[unit || '(sin unidad)'] || 0) + 1;

    if (shop === 'Coto' && extra.stores && typeof extra.stores === 'object' && !Array.isArray(extra.stores)) {
      cotoNestedStoreMaps += 1;
      cotoNestedStoreEntries += Object.keys(extra.stores).length;
    }

    // Preserve rows individually; duplicate EANs can represent distinct products/variants.
    if (available && price != null && price > 0) {
      normalized.push({
        provider: 'la-canasta',
        attribution: 'La Canasta (lacanastaindex.com) — CC BY 4.0 declarada por la metodología',
        sourceDate: row.date || null,
        merchant: shop,
        providerRecordId: row.sku_id || null,
        eanGtIn: eanValid ? ean : null,
        eanRaw: ean || null,
        eanSource: ean ? eanSource : null,
        eanValid,
        name: row.name || null,
        brand: row.brand || null,
        category: row.category || null,
        unitRaw: unit || null,
        unitMultiplierRaw: finiteNumber(row.unit_multiplier),
        priceAmount: price,
        currency: null,
        availability: 'available',
        sourceReference: extra.url || null,
        locality: null,
        postalCode: null,
        storePricesUnmapped: shop === 'Coto' && extra.stores ? Object.keys(extra.stores).length : null,
      });
    }
  }

  const duplicateEanGroups = [...duplicateGroups.entries()].filter(([, count]) => count > 1);
  const dates = [...new Set(rows.map((row) => row.date).filter(Boolean))].sort();
  const indexDates = [...new Set(indexRows.map((row) => row.date).filter(Boolean))].sort();
  const indexLatest = indexRows.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).at(-1) || null;

  return {
    report: {
      provider: 'La Canasta',
      license: 'CC BY 4.0 declarada en la metodología; conservar atribución.',
      attribution: 'La Canasta (lacanastaindex.com)',
      sourceFileDate: dates.at(-1) || null,
      rows: rows.length,
      dates: { first: dates[0] || null, last: dates.at(-1) || null, distinct: dates.length },
      shops,
      availability: { available: availableRows, unavailable: unavailableRows },
      priceQuality: { positivePriceRows, invalidOrNonPositivePriceRows: invalidPriceRows },
      ean: {
        fromMainColumn: eanSourceCounts.column,
        recoveredFromCotoExtra: eanSourceCounts.cotoExtra,
        missing: eanSourceCounts.missing,
        validGtin: validGtinCount,
        invalidGtin: invalidGtinCount,
        duplicateShopEanGroups: duplicateEanGroups.length,
        duplicateExamples: duplicateEanGroups.slice(0, 10).map(([key, count]) => ({ shop: key.split('\u0000')[0], ean: key.split('\u0000')[1], rows: count })),
      },
      coto: {
        rowsWithNestedEan: cotoNestedEanCount,
        rowsWithStorePriceMaps: cotoNestedStoreMaps,
        nestedStorePriceEntries: cotoNestedStoreEntries,
        warning: 'Los identificadores de tienda y sus precios no se convierten en precios locales: falta un mapa verificado de tienda a localidad/CP.',
      },
      units: Object.entries(units).sort((a, b) => b[1] - a[1]).map(([unit, count]) => ({ unit, count })),
      malformedExtraJsonRows: malformedExtraCount,
      index: {
        rows: indexRows.length,
        firstDate: indexDates[0] || null,
        lastDate: indexDates.at(-1) || null,
        latest: indexLatest ? {
          date: indexLatest.date,
          index_paid: finiteNumber(indexLatest.index_paid),
          index_regular: finiteNumber(indexLatest.index_regular),
          products_in_stock: finiteNumber(indexLatest.products_in_stock),
          products_compared: finiteNumber(indexLatest.products_compared),
        } : null,
      },
      export: {
        eligibleRows: normalized.length,
        excludedRows: rows.length - normalized.length,
        note: 'La salida conserva filas individuales, no deduplica EAN y no calcula precio unitario hasta validar la semántica de unidad y multiplicador.',
      },
    },
    normalized,
  };
}

function main() {
  const args = parseArgs(process.argv);
  if (!args.prices || !args.index) {
    throw new Error('Uso: node scripts/validate-la-canasta.mjs --prices archivo.csv.gz --index indice.csv [--out normalizados.jsonl]');
  }
  const pricesPath = path.resolve(args.prices);
  const indexPath = path.resolve(args.index);
  const priceRows = readCsv(pricesPath, ['date', 'shop', 'sku_id', 'name', 'price', 'available']);
  const indexRows = readCsv(indexPath);
  const { report, normalized } = summarize(priceRows, indexRows);

  if (args.out) {
    const outputPath = path.resolve(args.out);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const stream = fs.createWriteStream(outputPath, { encoding: 'utf8' });
    for (const row of normalized) stream.write(JSON.stringify(row) + '\n');
    stream.end();
    stream.on('finish', () => {
      report.export.outputFile = outputPath;
      process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    });
    stream.on('error', (error) => { throw error; });
    return;
  }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}

try { main(); } catch (error) {
  process.stderr.write((error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
}
