// lib/products/productContent.ts
// Save info_sections + nutrition (JSONB) and the matching field1–field5 columns.

import type { PoolClient } from "pg";
import type {
  ProductContentInput,
  ProductInfoSection,
} from "@/lib/validations/productContent";
import {
  MAX_INFO_DESCRIPTION,
  MAX_INFO_SECTIONS,
  MAX_INFO_TITLE,
  parseInfoSections,
} from "@/lib/validations/productContent";

// Only cache "yes" — so once the migration runs, the next request picks it up without a restart
let contentColumnsExist = false;

/**
 * Dev and production use different databases, so the migration may not have run everywhere yet.
 * Check first so product create/update/import keep working without these columns.
 */
export async function hasProductContentColumns(client: PoolClient): Promise<boolean> {
  if (contentColumnsExist) return true;

  const res = await client.query<{ count: number }>(
    `
    SELECT COUNT(*)::int AS count
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name = 'store_products'
      AND column_name IN ('info_sections', 'nutrition')
    `,
  );

  contentColumnsExist = res.rows[0]?.count === 2;
  return contentColumnsExist;
}

/** Excel / form slot → DB column names (field1_label … field5_value) */
export function infoFieldHeaders(slot: number): { label: string; value: string } {
  return {
    label: `Field ${slot} Label`,
    value: `Field ${slot} Value`,
  };
}

/** Turn up to 5 info sections into field1–field5 label/value params (null = clear slot). */
export function infoSectionsToFieldParams(sections: ProductInfoSection[]) {
  const labels: Array<string | null> = [];
  const values: Array<string | null> = [];

  for (let i = 0; i < MAX_INFO_SECTIONS; i++) {
    const section = sections[i];
    if (section && (section.title || section.description || section.links?.length)) {
      labels.push(section.title?.trim() || null);
      values.push(section.description?.trim() || null);
    } else {
      labels.push(null);
      values.push(null);
    }
  }

  return { labels, values };
}

/**
 * Read field1_label/value … field5_label/value from a product row.
 * Used when info_sections JSON is empty (older data that only used the field columns).
 */
export function fieldsToInfoSections(
  row: Record<string, unknown> | null | undefined,
): ProductInfoSection[] {
  if (!row) return [];

  const items: ProductInfoSection[] = [];
  for (let i = 1; i <= MAX_INFO_SECTIONS; i++) {
    const rawLabel = row[`field${i}_label`];
    const rawValue = row[`field${i}_value`];
    const titleRaw =
      rawLabel === null || rawLabel === undefined ? "" : String(rawLabel).trim();
    const descriptionRaw =
      rawValue === null || rawValue === undefined ? "" : String(rawValue).trim();
    if (!titleRaw && !descriptionRaw) continue;
    // Title is required by the schema — skip value-only slots
    if (!titleRaw) continue;
    items.push({
      title: titleRaw.slice(0, MAX_INFO_TITLE),
      description: descriptionRaw.slice(0, MAX_INFO_DESCRIPTION),
    });
  }
  return items;
}

/**
 * Prefer JSON info_sections (keeps optional links). Fall back to field1–field5.
 */
export function resolveInfoSections(
  infoSectionsRaw: unknown,
  row?: Record<string, unknown> | null,
): ProductInfoSection[] {
  const fromJson = parseInfoSections(infoSectionsRaw).items;
  if (fromJson.length > 0) return fromJson;
  return fieldsToInfoSections(row);
}

/**
 * Write the already-validated content for one product.
 * A field left undefined keeps its current DB value.
 * When infoSections is set, also writes field1_label/value … field5_label/value.
 */
export async function saveProductContent(
  client: PoolClient,
  productId: number | string,
  content: ProductContentInput,
): Promise<void> {
  if (content.infoSections === undefined && content.nutrition === undefined) return;

  if (!(await hasProductContentColumns(client))) {
    console.warn(
      "store_products.info_sections / nutrition columns are missing — skipped saving them. Run docs/migrations/2026-12-07-product-info-sections-nutrition.sql",
    );
    // Still try to save field1–field5 when info sections were sent
    if (content.infoSections !== undefined) {
      await saveInfoFieldColumns(client, productId, content.infoSections);
    }
    return;
  }

  // NULL parameter = "not sent", so COALESCE keeps the current value
  await client.query(
    `
    UPDATE store_products
    SET info_sections = COALESCE($1::jsonb, info_sections),
        nutrition = COALESCE($2::jsonb, nutrition)
    WHERE id = $3
    `,
    [
      content.infoSections === undefined ? null : JSON.stringify(content.infoSections),
      content.nutrition === undefined ? null : JSON.stringify(content.nutrition),
      productId,
    ],
  );

  // Keep the fixed field1–field5 columns in sync with the JSON list
  if (content.infoSections !== undefined) {
    await saveInfoFieldColumns(client, productId, content.infoSections);
  }
}

/** Write field1_label/value … field5_label/value from a validated section list. */
async function saveInfoFieldColumns(
  client: PoolClient,
  productId: number | string,
  sections: ProductInfoSection[],
): Promise<void> {
  const { labels, values } = infoSectionsToFieldParams(sections);

  await client.query(
    `
    UPDATE store_products
    SET
      field1_label = $1, field1_value = $2,
      field2_label = $3, field2_value = $4,
      field3_label = $5, field3_value = $6,
      field4_label = $7, field4_value = $8,
      field5_label = $9, field5_value = $10
    WHERE id = $11
    `,
    [
      labels[0],
      values[0],
      labels[1],
      values[1],
      labels[2],
      values[2],
      labels[3],
      values[3],
      labels[4],
      values[4],
      productId,
    ],
  );
}
