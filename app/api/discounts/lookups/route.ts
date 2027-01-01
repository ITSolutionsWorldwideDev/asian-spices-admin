import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";

export async function GET(req: NextRequest) {
  await requirePlatformAdmin();

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "products";
  const q = (searchParams.get("q") || "").trim();
  const ids = (searchParams.get("ids") || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

  if (type === "categories") {
    const result = await pool.query(
      `
      SELECT id::text AS id, name
      FROM store_categories
      WHERE ($1 = '' OR name ILIKE $2)
      ORDER BY name ASC
      LIMIT 50
      `,
      [q, `%${q}%`],
    );
    return NextResponse.json({ items: result.rows });
  }

  if (type === "customers") {
    const result = await pool.query(
      `
      SELECT id::text AS id,
             TRIM(CONCAT(COALESCE(first_name, ''), ' ', COALESCE(last_name, ''))) AS name,
             email,
             customer_type
      FROM store_customers
      WHERE ($1 = '' OR email ILIKE $2 OR first_name ILIKE $2 OR last_name ILIKE $2)
      ORDER BY created_at DESC NULLS LAST
      LIMIT 30
      `,
      [q, `%${q}%`],
    );
    return NextResponse.json({ items: result.rows });
  }

  if (ids.length) {
    const result = await pool.query(
      `
      SELECT id::text AS id, name, sku
      FROM store_products
      WHERE id = ANY($1::uuid[])
      ORDER BY name ASC
      `,
      [ids],
    );
    return NextResponse.json({ items: result.rows });
  }

  const result = await pool.query(
    `
    SELECT id::text AS id, name, sku
    FROM store_products
    WHERE ($1 = '' OR name ILIKE $2 OR sku ILIKE $2)
    ORDER BY name ASC
    LIMIT 30
    `,
    [q, `%${q}%`],
  );
  return NextResponse.json({ items: result.rows });
}
