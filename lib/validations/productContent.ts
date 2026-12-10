// lib/validations/productContent.ts
// Shape of the dynamic product info sections + nutrition table (JSONB on store_products).

import { z } from "zod";

// Matches store_products.field1_label/value … field5_label/value (5 fixed slots)
export const MAX_INFO_SECTIONS = 5;
/** Field label / section title — keep within ~30–60 chars; hard max is 60 */
export const MAX_INFO_TITLE = 60;
/** Field value / section description */
export const MAX_INFO_DESCRIPTION = 300;
const MAX_LINKS_PER_SECTION = 20;
const MAX_NUTRITION_ROWS = 50;

// Text field that also accepts numbers / null from Excel and trims spaces
function textField(max: number, requiredMessage?: string) {
  let schema = z.string().trim().max(max, `Must be ${max} characters or less`);
  if (requiredMessage) schema = schema.min(1, requiredMessage);
  return z.preprocess(
    (value) => (value === null || value === undefined ? "" : String(value)),
    schema,
  );
}

// Only allow site paths ("/recipes/biryani") or http(s) URLs — blocks "javascript:" and "//evil.com"
function isSafeHref(href: string) {
  if (href === "") return true;
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  return /^https?:\/\//i.test(href);
}

const hrefField = textField(500)
  .refine(isSafeHref, "Link must start with / or http(s)://")
  .transform((href) => href || undefined);

export const infoLinkSchema = z.object({
  label: textField(100, "Link label is required"),
  href: hrefField,
});

export const infoSectionSchema = z.object({
  title: textField(MAX_INFO_TITLE, "Section title is required"),
  description: textField(MAX_INFO_DESCRIPTION),
  links: z.preprocess(
    (value) => (value === null ? undefined : value),
    z
      .array(infoLinkSchema)
      .max(MAX_LINKS_PER_SECTION, `Max ${MAX_LINKS_PER_SECTION} links per section`)
      .optional(),
  ),
});

export const nutritionRowSchema = z.object({
  label: textField(200, "Nutrition label is required"),
  value: textField(100),
  // Excel cells may hold "true" / 1 instead of a real boolean
  indented: z.preprocess(
    (value) => value === true || value === "true" || value === 1 || value === "1",
    z.boolean(),
  ),
});

export const infoSectionsSchema = z
  .array(infoSectionSchema)
  .max(MAX_INFO_SECTIONS, `Max ${MAX_INFO_SECTIONS} info sections`);

export const nutritionSchema = z
  .array(nutritionRowSchema)
  .max(MAX_NUTRITION_ROWS, `Max ${MAX_NUTRITION_ROWS} nutrition rows`);

export type ProductInfoLink = z.infer<typeof infoLinkSchema>;
export type ProductInfoSection = z.infer<typeof infoSectionSchema>;
export type ProductNutritionRow = z.infer<typeof nutritionRowSchema>;

export type LenientParseResult<T> = {
  items: T[];
  /** true when the value was not valid JSON / not a list, or some entries were dropped */
  hadProblems: boolean;
};

/**
 * Safe reader for JSON text or an array (DB value, Excel cell, old data).
 * Never throws: bad JSON → [], bad entries are skipped, good entries are kept.
 */
function parseLenient<T>(
  raw: unknown,
  itemSchema: z.ZodType<T>,
  maxItems: number,
): LenientParseResult<T> {
  if (raw === undefined || raw === null) return { items: [], hadProblems: false };

  let value: unknown = raw;
  if (typeof raw === "string") {
    if (raw.trim() === "") return { items: [], hadProblems: false };
    try {
      value = JSON.parse(raw);
    } catch {
      return { items: [], hadProblems: true };
    }
  }

  if (!Array.isArray(value)) return { items: [], hadProblems: true };

  const items: T[] = [];
  let hadProblems = value.length > maxItems;
  for (const entry of value.slice(0, maxItems)) {
    const result = itemSchema.safeParse(entry);
    if (result.success) items.push(result.data);
    else hadProblems = true;
  }
  return { items, hadProblems };
}

export function parseInfoSections(raw: unknown) {
  return parseLenient(raw, infoSectionSchema, MAX_INFO_SECTIONS);
}

export function parseNutrition(raw: unknown) {
  return parseLenient(raw, nutritionRowSchema, MAX_NUTRITION_ROWS);
}

/** Turn the first Zod issue into one readable line, e.g. "Info section 2: Section title is required" */
function firstIssueMessage(error: z.ZodError, rowLabel: string) {
  const issue = error.issues[0];
  const rowIndex = typeof issue?.path[0] === "number" ? issue.path[0] : null;
  const prefix = rowIndex === null ? rowLabel : `${rowLabel} ${rowIndex + 1}`;
  return `${prefix}: ${issue?.message ?? "invalid value"}`;
}

export type ProductContentInput = {
  /** undefined = field not sent, so keep what is in the DB */
  infoSections?: ProductInfoSection[];
  nutrition?: ProductNutritionRow[];
};

/**
 * Strict check for the product create/update API.
 * Returns an error message instead of throwing so the route can answer 400.
 */
export function validateProductContent(body: {
  info_sections?: unknown;
  nutrition?: unknown;
}): { ok: true; value: ProductContentInput } | { ok: false; error: string } {
  const value: ProductContentInput = {};

  if (body.info_sections !== undefined) {
    const result = infoSectionsSchema.safeParse(body.info_sections ?? []);
    if (!result.success) {
      return { ok: false, error: firstIssueMessage(result.error, "Info section") };
    }
    value.infoSections = result.data;
  }

  if (body.nutrition !== undefined) {
    const result = nutritionSchema.safeParse(body.nutrition ?? []);
    if (!result.success) {
      return { ok: false, error: firstIssueMessage(result.error, "Nutrition row") };
    }
    value.nutrition = result.data;
  }

  return { ok: true, value };
}
