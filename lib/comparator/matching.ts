import { normalizeComparatorProduct, normalizeComparatorText } from "./normalization";
import type { ComparatorMatch, ComparatorProductInput } from "./types";

function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(left.split(" ").filter(Boolean));
  const rightTokens = new Set(right.split(" ").filter(Boolean));
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let intersection = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) intersection += 1;
  }

  const union = new Set([...leftTokens, ...rightTokens]).size;
  return union === 0 ? 0 : intersection / union;
}

export function classifyComparatorMatch(
  leftInput: ComparatorProductInput,
  rightInput: ComparatorProductInput,
): ComparatorMatch {
  const left = normalizeComparatorProduct(leftInput);
  const right = normalizeComparatorProduct(rightInput);

  if (left.ean && right.ean && left.ean === right.ean) {
    return {
      type: "exact",
      confidence: "high",
      reason: "Coincidencia por código EAN/GTIN.",
    };
  }

  const hasComparableIdentity =
    Boolean(left.normalizedName) &&
    Boolean(right.normalizedName) &&
    Boolean(left.normalizedBrand) &&
    Boolean(right.normalizedBrand) &&
    left.normalizedBrand === right.normalizedBrand &&
    Boolean(left.baseUnit) &&
    left.baseUnit === right.baseUnit;

  if (hasComparableIdentity) {
    const sameName = left.normalizedName === right.normalizedName;
    const sameVariant = left.normalizedVariant === right.normalizedVariant;
    const sameQuantity = left.quantity !== null && left.quantity === right.quantity;

    const conflictingEan = Boolean(left.ean && right.ean && left.ean !== right.ean);

    if (!conflictingEan && sameName && sameVariant && sameQuantity) {
      return {
        type: "exact",
        confidence: "high",
        reason: "Coinciden marca, nombre, variante y presentación normalizada.",
      };
    }

    const similarity = tokenSimilarity(left.normalizedName, right.normalizedName);
    if (sameName || similarity >= 0.6) {
      return {
        type: "similar",
        confidence: sameName ? "high" : "moderate",
        reason: "Coincide la marca y el producto es parecido, pero cambia la presentación, variante o descripción.",
      };
    }
  }

  // Text similarity alone is deliberately insufficient to claim equivalence.
  const leftName = normalizeComparatorText(leftInput.name);
  const rightName = normalizeComparatorText(rightInput.name);
  if (leftName && rightName && leftName === rightName && left.baseUnit && left.baseUnit === right.baseUnit) {
    return {
      type: "similar",
      confidence: "low",
      reason: "El nombre coincide, pero faltan atributos suficientes para confirmar equivalencia.",
    };
  }

  return {
    type: "unknown",
    confidence: "low",
    reason: "No hay información suficiente para afirmar que sean el mismo producto o una alternativa comparable.",
  };
}
