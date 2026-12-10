// lib/products/importUpsert.ts

import { normalizeProductCode } from "@/lib/products/uniqueCodes";
import { excelWeight } from "@/lib/products/excelRow";
import { productSlug } from "@/lib/utils/slugify";
import {
  infoFieldHeaders,
  fieldsToInfoSections,
} from "@/lib/products/productContent";
import {
  MAX_INFO_DESCRIPTION,
  MAX_INFO_SECTIONS,
  MAX_INFO_TITLE,
  parseInfoSections,
  parseNutrition,
  type ProductInfoSection,
  type ProductNutritionRow,
} from "@/lib/validations/productContent";

export type ImportAction = "create" | "update" | "skip";

/** Legacy single JSON column — still accepted if the new Field N columns are empty */
export const INFO_SECTIONS_HEADER = "Info Sections";
export const NUTRITION_HEADER = "Nutrition";

export type ExistingProduct = {
  id: number;
  sku: string | null;
  item_code: string | null;
  name: string;
  slug: string | null;
  description: string | null;
  health_benefits: string | null;
  base_price: number | null;
  weight: string | null;
  quantity: number | null;
  discount_type: string | null;
  discount_value: number | null;
  status: number | null;
  country_of_origin: string | null;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  b2b_prices: Array<{ min_quantity: number; price: number }> | null;
  info_sections: ProductInfoSection[];
  nutrition: ProductNutritionRow[];
};

export type ResolvedImportValues = {
  name: string;
  slug: string;
  sku: string;
  itemCode: string;
  category: string;
  subcategory: string;
  brand: string;
  countryOfOrigin: string | null;
  description: string | null;
  healthBenefits: string | null;
  basePrice: number;
  weight: string | null;
  quantity: number;
  discountType: string | null;
  discountValue: number | null;
  status: number;
  b2bPrices: Array<{ min_quantity: number; price: number }> | null;
  b2bPricesProvided: boolean;
  infoSections: ProductInfoSection[];
  /** false when no Field N / Info Sections cells were filled — then the DB value is kept */
  infoSectionsProvided: boolean;
  nutrition: ProductNutritionRow[];
  nutritionProvided: boolean;
  /** Non-blocking notes for the preview (e.g. bad JSON that was ignored) */
  warnings: string[];
};

const DEFAULT_QUANTITY = 9999;

function normText(value: unknown): string {
  return String(value ?? "").trim();
}

function normKey(value: unknown): string {
  return normText(value).toLowerCase();
}

function normNullable(value: unknown): string | null {
  const text = normText(value);
  return text === "" ? null : text;
}

function normNumber(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Map spreadsheet discount type labels to the values the product form uses. */
export function normalizeImportDiscountType(
  value: unknown,
): "percentage" | "fixed" | null {
  const raw = normNullable(value);
  if (!raw) return null;
  const t = raw.toLowerCase();
  if (t === "percentage" || t === "percent" || t === "%") return "percentage";
  if (t === "fixed" || t === "flat" || t === "fixed amount") return "fixed";
  return null;
}

/**
 * Same pairing rules as the product form:
 * - Discount Value requires Discount Type
 * - Discount Type requires Discount Value
 */
export function getImportDiscountFieldErrors(
  row: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const typeRaw = normNullable(row["Discount Type"]);
  const type = normalizeImportDiscountType(typeRaw);
  const value = normNumber(row["Discount Value"]);
  const hasTypeCell = Boolean(typeRaw);
  const hasValue = value != null;

  if (hasValue && !hasTypeCell) {
    errors["Discount Type"] = "required when Discount Value is set";
  }

  if (hasTypeCell && !type) {
    errors["Discount Type"] = "must be percentage or fixed";
  }

  if (hasTypeCell && type && !hasValue) {
    errors["Discount Value"] = "required when Discount Type is set";
  }

  if (type === "percentage" && value != null && value > 100) {
    errors["Discount Value"] = "percentage cannot exceed 100";
  }

  if (type === "fixed" && value != null) {
    const base = Number(row["Base Price"]);
    if (Number.isFinite(base) && base > 0 && value > base) {
      errors["Discount Value"] = "cannot exceed Base Price";
    }
  }

  return errors;
}

function parseB2bPrices(
  raw: unknown,
): Array<{ min_quantity: number; price: number }> | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return null;
  }
  try {
    const parsed = JSON.parse(String(raw));
    if (!Array.isArray(parsed)) return null;
    return parsed
      .map((t) => ({
        min_quantity: Number(t.min_quantity),
        price: Number(t.price),
      }))
      .filter((t) => Number.isFinite(t.min_quantity) && Number.isFinite(t.price))
      .sort((a, b) => a.min_quantity - b.min_quantity);
  } catch {
    return null;
  }
}

function cellIsEmpty(raw: unknown): boolean {
  return raw === undefined || raw === null || String(raw).trim() === "";
}

/**
 * Read one JSON content cell. Never throws.
 * - empty / missing cell → not provided (keep DB value)
 * - invalid JSON or not a list → not provided + warning
 * - list with some bad entries → keep the good entries + warning
 */
function readContentCell<T>(
  raw: unknown,
  header: string,
  parse: (raw: unknown) => { items: T[]; hadProblems: boolean },
  warnings: string[],
): { items: T[]; provided: boolean } {
  if (cellIsEmpty(raw)) return { items: [], provided: false };

  const { items, hadProblems } = parse(raw);
  if (!hadProblems) return { items, provided: true };

  if (items.length === 0) {
    warnings.push(`${header}: not valid JSON — ignored (current value kept)`);
    return { items: [], provided: false };
  }
  warnings.push(`${header}: some entries were invalid and skipped`);
  return { items, provided: true };
}

/**
 * Read Field 1 Label / Field 1 Value … Field 5 Label / Field 5 Value.
 * Any filled cell means the block is provided (empty slots clear that field on save).
 */
function readInfoFieldColumns(
  row: Record<string, unknown>,
  warnings: string[],
): { items: ProductInfoSection[]; provided: boolean } {
  let anyFilled = false;
  const fieldRow: Record<string, unknown> = {};

  for (let i = 1; i <= MAX_INFO_SECTIONS; i++) {
    const { label, value } = infoFieldHeaders(i);
    const labelRaw = row[label];
    const valueRaw = row[value];
    if (!cellIsEmpty(labelRaw) || !cellIsEmpty(valueRaw)) anyFilled = true;
    const labelText = cellIsEmpty(labelRaw) ? null : normText(labelRaw);
    const valueText = cellIsEmpty(valueRaw) ? null : normText(valueRaw);

    if (labelText && labelText.length > MAX_INFO_TITLE) {
      warnings.push(
        `${label}: truncated to ${MAX_INFO_TITLE} characters`,
      );
    }
    if (valueText && valueText.length > MAX_INFO_DESCRIPTION) {
      warnings.push(
        `${value}: truncated to ${MAX_INFO_DESCRIPTION} characters`,
      );
    }

    fieldRow[`field${i}_label`] = labelText
      ? labelText.slice(0, MAX_INFO_TITLE)
      : null;
    fieldRow[`field${i}_value`] = valueText
      ? valueText.slice(0, MAX_INFO_DESCRIPTION)
      : null;

    // Value without a label cannot be saved (title is required)
    if (cellIsEmpty(labelRaw) && !cellIsEmpty(valueRaw)) {
      warnings.push(
        `${label}: value was filled but label is empty — that slot was skipped`,
      );
    }
  }

  if (!anyFilled) return { items: [], provided: false };
  return { items: fieldsToInfoSections(fieldRow), provided: true };
}

function b2bKey(
  tiers: Array<{ min_quantity: number; price: number }> | null | undefined,
): string {
  if (!tiers?.length) return "";
  return JSON.stringify(
    tiers.map((t) => ({
      min_quantity: Number(t.min_quantity),
      price: Number(t.price),
    })),
  );
}

export function resolveImportValues(
  row: Record<string, unknown>,
  opts: {
    sku: string;
    itemCode: string;
  },
): ResolvedImportValues {
  const weight = excelWeight(row);
  const quantityRaw = row.Quantity;
  const quantity =
    quantityRaw === undefined || quantityRaw === ""
      ? DEFAULT_QUANTITY
      : Number(quantityRaw);

  const b2bRaw = row["B2B Prices"];
  const b2bPricesProvided =
    b2bRaw !== undefined && b2bRaw !== null && String(b2bRaw).trim() !== "";

  const warnings: string[] = [];

  // Prefer the 5 Field Label/Value columns; fall back to legacy JSON "Info Sections"
  const fromFields = readInfoFieldColumns(row, warnings);
  const fromJson = readContentCell(
    row[INFO_SECTIONS_HEADER],
    INFO_SECTIONS_HEADER,
    parseInfoSections,
    warnings,
  );
  const infoSections = fromFields.provided
    ? fromFields
    : fromJson;

  const nutrition = readContentCell(
    row[NUTRITION_HEADER],
    NUTRITION_HEADER,
    parseNutrition,
    warnings,
  );

  return {
    name: normText(row.Name),
    slug: productSlug(
      normText(row.Slug) || normText(row.Name),
      weight,
    ),
    sku: opts.sku,
    itemCode: opts.itemCode,
    category: normText(row.Category),
    subcategory: normText(row.Subcategory),
    brand: normText(row.Brand),
    countryOfOrigin: normNullable(row["Country of Origin"]),
    description: normNullable(row.Description),
    healthBenefits: normNullable(row["Health Benefits"]),
    basePrice: Number(row["Base Price"]),
    weight,
    quantity,
    discountType: normalizeImportDiscountType(row["Discount Type"]),
    discountValue: normNumber(row["Discount Value"]),
    status: normText(row.Status) === "Inactive" ? 0 : 1,
    b2bPrices: b2bPricesProvided ? parseB2bPrices(b2bRaw) : null,
    b2bPricesProvided,
    infoSections: infoSections.items,
    infoSectionsProvided: infoSections.provided,
    nutrition: nutrition.items,
    nutritionProvided: nutrition.provided,
    warnings,
  };
}

/** Match key for import upsert: name + brand + weight (not SKU / item code). */
export function productIdentityKey(
  name: unknown,
  brand: unknown,
  weight: unknown,
): string {
  const weightKey = normText(weight)
    .toLowerCase()
    .replace(/(\d+)\s*([a-zA-Z]+)/g, "$1$2")
    .replace(/\s+/g, "");
  return `${normKey(name)}|${normKey(brand)}|${weightKey}`;
}

export function findExistingProduct(
  row: Record<string, unknown>,
  byIdentity: Map<string, ExistingProduct>,
): {
  existing: ExistingProduct | null;
  conflict: string | null;
} {
  const name = normText(row.Name);
  const brand = normText(row.Brand);
  if (!name || !brand) {
    return { existing: null, conflict: null };
  }

  const key = productIdentityKey(name, brand, excelWeight(row) ?? row.Weight);
  return {
    existing: byIdentity.get(key) ?? null,
    conflict: null,
  };
}

/** Field labels that differ between DB product and import row (for preview). */
export function getProductChanges(
  existing: ExistingProduct,
  next: ResolvedImportValues,
): string[] {
  const changes: string[] = [];

  if (normKey(existing.name) !== normKey(next.name)) changes.push("Name");
  if (normText(existing.slug) !== next.slug) changes.push("Slug");
  if (
    normalizeProductCode(existing.sku).toLowerCase() !== next.sku.toLowerCase()
  )
    changes.push("SKU");
  if (
    normalizeProductCode(existing.item_code).toLowerCase() !==
    next.itemCode.toLowerCase()
  )
    changes.push("Item Code");
  if (normKey(existing.category) !== normKey(next.category))
    changes.push("Category");
  if (normKey(existing.subcategory) !== normKey(next.subcategory))
    changes.push("Subcategory");
  if (normKey(existing.brand) !== normKey(next.brand)) changes.push("Brand");
  if (normKey(existing.country_of_origin) !== normKey(next.countryOfOrigin))
    changes.push("Country of Origin");
  if (normText(existing.description) !== normText(next.description))
    changes.push("Description");
  if (normText(existing.health_benefits) !== normText(next.healthBenefits))
    changes.push("Health Benefits");
  if (Number(existing.base_price ?? 0) !== Number(next.basePrice))
    changes.push("Base Price");
  if (normText(existing.weight) !== normText(next.weight))
    changes.push("Weight");
  if (Number(existing.quantity ?? 0) !== Number(next.quantity))
    changes.push("Quantity");
  if (normKey(existing.discount_type) !== normKey(next.discountType))
    changes.push("Discount Type");
  if (Number(existing.discount_value ?? 0) !== Number(next.discountValue ?? 0))
    changes.push("Discount Value");
  if (Number(existing.status ?? 0) !== Number(next.status))
    changes.push("Status");

  if (next.b2bPricesProvided) {
    if (b2bKey(existing.b2b_prices) !== b2bKey(next.b2bPrices)) {
      changes.push("B2B Prices");
    }
  }

  if (
    next.infoSectionsProvided &&
    JSON.stringify(existing.info_sections ?? []) !== JSON.stringify(next.infoSections)
  ) {
    changes.push("Info Sections (Field 1–5)");
  }
  if (
    next.nutritionProvided &&
    JSON.stringify(existing.nutrition ?? []) !== JSON.stringify(next.nutrition)
  ) {
    changes.push(NUTRITION_HEADER);
  }

  return changes;
}

export function productHasChanges(
  existing: ExistingProduct,
  next: ResolvedImportValues,
): boolean {
  return getProductChanges(existing, next).length > 0;
}

export function decideImportAction(
  existing: ExistingProduct | null,
  next: ResolvedImportValues,
): ImportAction {
  if (!existing) return "create";
  return productHasChanges(existing, next) ? "update" : "skip";
}

export { DEFAULT_QUANTITY };
