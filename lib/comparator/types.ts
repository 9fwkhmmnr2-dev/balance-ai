export type ComparatorQuantityUnit = "mg" | "g" | "kg" | "ml" | "l" | "unit";
export type ComparatorBaseUnit = "g" | "ml" | "unit";
export type ComparatorDisplayUnit = "kg" | "l" | "unit";

export type ComparatorProductInput = {
  name: string;
  brand?: string | null;
  variant?: string | null;
  ean?: string | null;
  quantity?: number | null;
  unit?: ComparatorQuantityUnit | null;
};

export type NormalizedComparatorProduct = {
  name: string;
  normalizedName: string;
  brand: string | null;
  normalizedBrand: string | null;
  variant: string | null;
  normalizedVariant: string | null;
  ean: string | null;
  quantity: number | null;
  baseUnit: ComparatorBaseUnit | null;
};

export type ComparatorMatchType = "exact" | "similar" | "unknown";

export type ComparatorMatch = {
  type: ComparatorMatchType;
  confidence: "high" | "moderate" | "low";
  reason: string;
};

export type ComparableUnitPrice = {
  amount: number;
  currency: string;
  displayUnit: ComparatorDisplayUnit;
};
