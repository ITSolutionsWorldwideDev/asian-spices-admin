// lib/products/productContent.ts
// Save info_sections + nutrition (JSONB) on store_products.

import type { PoolClient } from "pg";
import type { ProductContentInput } from "@/lib/validations/productContent";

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

/**
 * Write the already-validated content for one product.
 * A field left undefined keeps its current DB value.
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
}
