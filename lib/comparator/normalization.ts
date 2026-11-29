import type {
  ComparatorDisplayUnit,
  ComparatorQuantityUnit,
  ComparableUnitPrice,
  NormalizedComparatorProduct,
  ComparatorProductInput,
} from "./types";

export function normalizeComparatorText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeComparatorEan(value?: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, "");
  return [8, 12, 13, 14].includes(digits.length) ? digits : null;
}

export function normalizeQuantity(
  quantity?: number | null,
  unit?: ComparatorQuantityUnit | null,
): { quantity: number; baseUnit: "g" | "ml" | "unit" } | null {
  if (quantity === null || quantity === undefined || !Number.isFinite(quantity) || quantity <= 0 || !unit) {
    return null;
  }

  switch (unit) {
    case "mg":
      return { quantity: quantity / 1000, baseUnit: "g" };
    case "g":
      return { quantity, baseUnit: "g" };
    case "kg":
      return { quantity: quantity * 1000, baseUnit: "g" };
    case "ml":
      return { quantity, baseUnit: "ml" };
    case "l":
      return { quantity: quantity * 1000, baseUnit: "ml" };
    case "unit":
      return { quantity, baseUnit: "unit" };
    default:
      return null;
  }
}

export function normalizeComparatorProduct(
  product: ComparatorProductInput,
): NormalizedComparatorProduct {
  const normalizedQuantity = normalizeQuantity(product.quantity, product.unit);
  const brand = product.brand?.trim() || null;
  const variant = product.variant?.trim() || null;

  return {
    name: product.name.trim(),
    normalizedName: normalizeComparatorText(product.name),
    brand,
    normalizedBrand: brand ? normalizeComparatorText(brand) : null,
    variant,
    normalizedVariant: variant ? normalizeComparatorText(variant) : null,
    ean: normalizeComparatorEan(product.ean),
    quantity: normalizedQuantity?.quantity ?? null,
    baseUnit: normalizedQuantity?.baseUnit ?? null,
  };
}

export function calculateComparableUnitPrice(
  price: number,
  currency: string,
  quantity: number,
  unit: ComparatorQuantityUnit,
): ComparableUnitPrice | null {
  if (!Number.isFinite(price) || price < 0) return null;
  if (!/^[A-Z]{3}$/.test(currency)) return null;

  const normalized = normalizeQuantity(quantity, unit);
  if (!normalized) return null;

  let amount: number;
  let displayUnit: ComparatorDisplayUnit;

  if (normalized.baseUnit === "g") {
    amount = (price * 1000) / normalized.quantity;
    displayUnit = "kg";
  } else if (normalized.baseUnit === "ml") {
    amount = (price * 1000) / normalized.quantity;
    displayUnit = "l";
  } else {
    amount = price / normalized.quantity;
    displayUnit = "unit";
  }

  if (!Number.isFinite(amount)) return null;

  return {
    amount: Number(amount.toFixed(6)),
    currency,
    displayUnit,
  };
}
