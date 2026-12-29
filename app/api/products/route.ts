// app/api/products/route.ts

import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";
import { logAudit } from "@/lib/audit";
import { resolveRequestGeo } from "@/lib/audit/geo";
import {
  findProductCodeConflict,
  normalizeProductCode,
  uniqueViolationResponse,
} from "@/lib/products/uniqueCodes";
import { allocateNextSku } from "@/lib/products/sku";
import { allocateNextItemCode } from "@/lib/products/itemCode";
import {
  allocateUniqueProductSlug,
  resolveBrandNameForSlug,
} from "@/lib/products/product-slug";
import { validateProductContent } from "@/lib/validations/productContent";
import { saveProductContent } from "@/lib/products/productContent";
import { syncOneMerchantProductSafe } from "@/lib/merchant/sync";
import { removeOneMerchantProductSafe } from "@/lib/merchant/sync";

/* ------------------ GET (List Products) ------------------ */
export async function GET(req: NextRequest) {
  await requirePlatformAdmin();

  const { searchParams } = new URL(req.url);
  const search = searchParams.get("search");
  const category = searchParams.get("category");
  const brand = searchParams.get("brand");
  const status = searchParams.get("status");
  const sort = searchParams.get("sort");
  const hasImages = searchParams.get("hasImages"); // "with" | "without"

  const conditions: string[] = [];
  const values: any[] = [];

  if (search) {
    values.push(`%${search}%`);
    conditions.push(`(p.name ILIKE $${values.length} OR p.sku ILIKE $${values.length})`);
  }
  if (category) {
    values.push(`%${category}%`);
    conditions.push(`c.name ILIKE $${values.length}`);
  }
  if (brand) {
    values.push(`%${brand}%`);
    conditions.push(`b.name ILIKE $${values.length}`);
  }
  if (status !== null && status !== "") {
    values.push(Number(status));
    conditions.push(`p.status = $${values.length}`);
  }
  if (hasImages === "with") {
    conditions.push(
      `EXISTS (SELECT 1 FROM store_product_images spi WHERE spi.product_id = p.id)`,
    );
  } else if (hasImages === "without") {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM store_product_images spi WHERE spi.product_id = p.id)`,
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  let orderBy = `ORDER BY p.name ASC`;

  if (sort === "price_asc") orderBy = `ORDER BY p.base_price ASC`;
  else if (sort === "price_desc") orderBy = `ORDER BY p.base_price DESC`;
  else if (sort === "newest") orderBy = `ORDER BY p.created_at DESC`;
  else if (sort === "desc" || sort === "descending") orderBy = `ORDER BY p.name DESC`;
  else if (sort === "asc" || sort === "ascending") orderBy = `ORDER BY p.name ASC`;

  const query = `
    SELECT 
      p.*,
      c.name AS category,
      sc.name AS subcategory,
      b.name AS brand,
      (
        SELECT price
        FROM store_product_prices spp
        WHERE spp.product_id = p.id
          AND spp.customer_type = 'B2C'
        ORDER BY min_quantity ASC
        LIMIT 1
      ) AS b2c_price
    FROM store_products p
    LEFT JOIN store_categories c ON c.id = p.category_id
    LEFT JOIN store_subcategories sc ON sc.id = p.subcategory_id
    LEFT JOIN store_brands b ON b.brand_id = p.brand_id
    ${whereClause}
    ${orderBy}
  `;

  const result = await pool.query(query, values);
  return NextResponse.json({ items: result.rows });
}

/* ------------------ POST (Create Product) ------------------ */
export async function POST(req: NextRequest) {
  await requirePlatformAdmin();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    const body = await req.json();

    const content = validateProductContent(body);
    if (!content.ok) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: content.error }, { status: 400 });
    }

    let sku = normalizeProductCode(body.sku);
    let itemCode = normalizeProductCode(body.item_code);

    if (!sku) {
      sku = await allocateNextSku(client);
    }

    if (!itemCode) {
      itemCode = await allocateNextItemCode(client);
    }

    const conflict = await findProductCodeConflict(client, {
      sku,
      item_code: itemCode,
    });
    if (conflict) {
      await client.query("ROLLBACK");
      return NextResponse.json(conflict, { status: 409 });
    }

    const weight =
      body.weight === undefined || body.weight === null || String(body.weight).trim() === ""
        ? null
        : String(body.weight).trim();

    const brandName = await resolveBrandNameForSlug(client, body.brand_id);
    const slug = await allocateUniqueProductSlug(
      client,
      body.slug || body.name,
      null,
      brandName,
    );

    const productInsertQuery = `
      INSERT INTO store_products (
        name, slug, sku, item_code, country_id, country_of_origin, category_id, subcategory_id, brand_id,
        description, health_benefits, base_price, sale_price, purchase_price, 
        customer_type, promo_code, quantity, discount_type, discount_value, status, weight
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)
      RETURNING *
    `;

    const quantity =
      Number.isFinite(Number(body.quantity)) && Number(body.quantity) >= 1
        ? Number(body.quantity)
        : 99999;

    const productResult = await client.query(productInsertQuery, [
      body.name,
      slug,
      sku,
      itemCode,
      body.country_id || null,
      body.country_of_origin || null,
      body.category_id,
      body.subcategory_id,
      body.brand_id,
      body.description,
      body.health_benefits,
      body.base_price,
      body.sale_price || null,
      body.purchase_price || null,
      body.customer_type || "B2C",
      body.promo_code || null,
      quantity,
      body.discount_type || null,
      body.discount_value || null,
      body.status ?? 1,
      weight,
    ]);

    const productId = productResult.rows[0].id;

    await saveProductContent(client, productId, content.value);

    if (body.country_ids?.length) {
      const values = body.country_ids.map((_: any, i: number) => `($1, $${i + 2})`).join(",");
      await client.query(
        `INSERT INTO store_product_countries (product_id, country_id) VALUES ${values}`,
        [productId, ...body.country_ids]
      );
    }

    // Populate Standalone Discount Records Table
    if (body.discount_type || body.promo_code) {
      await client.query(
        `INSERT INTO store_product_discount (product_id, customer_type, discount_type, discount_value, promo_code, status)
         VALUES ($1, $2, $3, $4, $5, 1)`,
        [
          productId,
          body.customer_type || "B2C",
          body.discount_type || null,
          body.discount_value || null,
          body.promo_code || null,
        ]
      );
    }

    // Insert Base Pricing record
    await client.query(
      `INSERT INTO store_product_prices (product_id, customer_type, min_quantity, price)
       VALUES ($1, $2, 1, $3)`,
      [productId, body.customer_type || "B2C", body.base_price]
    );

    // If B2B, loop and insert wholesale pricing tiers
    if (body.customer_type === "B2B" && body.b2b_prices?.length) {
      for (const tier of body.b2b_prices) {
        await client.query(
          `INSERT INTO store_product_prices (product_id, customer_type, min_quantity, price)
           VALUES ($1, 'B2B', $2, $3)`,
          [productId, tier.min_quantity, tier.price]
        );
      }
    }

    // Assign product to selected partner stores
    const storeIds: string[] = Array.isArray(body.store_ids)
      ? body.store_ids.filter(Boolean)
      : [];
    if (storeIds.length > 0) {
      await client.query(
        `
        INSERT INTO store_product_catalog (store_id, product_id, price, quantity, status)
        SELECT s.id, $1, COALESCE($2, 0), COALESCE($3, 0), 1
        FROM unnest($4::uuid[]) AS s(id)
        ON CONFLICT (store_id, product_id) DO NOTHING
        `,
        [productId, body.base_price ?? 0, quantity, storeIds],
      );
    }

    await client.query("COMMIT");
    // Send the new product to Merchant Center after it is saved
    await syncOneMerchantProductSafe(String(productId));
    return NextResponse.json(productResult.rows[0], { status: 201 });
  } catch (e: any) {
    await client.query("ROLLBACK");
    console.error(e);
    if (e.code === "23505") {
      return NextResponse.json(uniqueViolationResponse(e.constraint), { status: 409 });
    }
    return NextResponse.json({ error: "Failed to create product", detail: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}

/* ------------------ DELETE (Remove Product) ------------------ */
export async function DELETE(req: NextRequest) {
  const actor = await requirePlatformAdmin();
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  if (!id) return NextResponse.json({ error: "Product ID required" }, { status: 400 });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM store_order_items WHERE product_id = $1", [id]);
    await client.query("DELETE FROM store_product_prices WHERE product_id = $1", [id]);
    const result = await client.query(
      "DELETE FROM store_products WHERE id = $1 RETURNING id, name, sku",
      [id],
    );

    if (!result.rows.length) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    const deleted = result.rows[0];

    await client.query("COMMIT");

    const geo = await resolveRequestGeo(req);

    await logAudit({
      actorId: actor.id,
      action: "deleted product",
      entity: "product",
      entityId: deleted.id,
      metadata: {
        name: deleted.name,
        sku: deleted.sku,
        email: actor.email ?? null,
        ip: geo.ip,
        city: geo.city,
        country: geo.country,
      },
    });

    // Remove the deleted product UUID from Merchant Center
    await removeOneMerchantProductSafe(String(deleted.id || ""));

    return NextResponse.json({ message: "Product deleted successfully" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    return NextResponse.json({ error: "Failed to delete product" }, { status: 500 });
  } finally {
    client.release();
  }
}


/* import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";

// ------------------ GET (List Products) ------------------

export async function GET(req: NextRequest) {
  await requirePlatformAdmin();

  const { searchParams } = new URL(req.url);

  const search = searchParams.get("search");
  const category = searchParams.get("category");
  const brand = searchParams.get("brand");
  const status = searchParams.get("status");
  const sort = searchParams.get("sort");

  const conditions: string[] = [];
  const values: any[] = [];

  // ---------------- FILTERS ----------------

  if (search) {
    values.push(`%${search}%`);
    conditions.push(
      `(p.name ILIKE $${values.length} OR p.sku ILIKE $${values.length})`,
    );
  }

  if (category) {
    values.push(`%${category}%`);
    conditions.push(`c.name ILIKE $${values.length}`);
  }

  if (brand) {
    values.push(`%${brand}%`);
    conditions.push(`b.name ILIKE $${values.length}`);
  }

  if (status !== null && status !== "") {
    values.push(Number(status));
    conditions.push(`p.status = $${values.length}`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  // ---------------- SORTING ----------------

  let orderBy = `ORDER BY p.created_at DESC`;

  if (sort === "price_asc") {
    orderBy = `ORDER BY p.base_price ASC`;
  } else if (sort === "price_desc") {
    orderBy = `ORDER BY p.base_price DESC`;
  } else if (sort === "newest") {
    orderBy = `ORDER BY p.created_at DESC`;
  }

  // ---------------- QUERY ----------------

  const query = `
    SELECT 
      p.*,
      c.name AS category,
      sc.name AS subcategory,
      b.name AS brand,
      (
        SELECT price
        FROM store_product_prices spp
        WHERE spp.product_id = p.id
          AND spp.customer_type = 'B2C'
        ORDER BY min_quantity ASC
        LIMIT 1
      ) AS b2c_price
    FROM store_products p
    LEFT JOIN store_categories c ON c.id = p.category_id
    LEFT JOIN store_subcategories sc ON sc.id = p.subcategory_id
    LEFT JOIN store_brands b ON b.brand_id = p.brand_id
    ${whereClause}
    ${orderBy}
    `;

  // console.log("query product listing === ", query);
  // console.log("query product values === ", values);

  const result = await pool.query(query, values);
  return NextResponse.json({ items: result.rows });
}
// ------------------ POST (Create Product) ------------------

export async function POST(req: NextRequest) {
  // await requireStorePermission(PERMISSIONS.MANAGE_PRODUCTS);
  // const store = await getCurrentStoreAPI(req);

  await requirePlatformAdmin();

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const body = await req.json();
    const brandName = await resolveBrandNameForSlug(client, body.brand_id);
    const slug = await allocateUniqueProductSlug(
      client,
      body.slug || body.name,
      null,
      brandName,
    );

    const product = await client.query(
      `
      INSERT INTO store_products
      (name, slug, sku, item_code,
       country_id, category_id, subcategory_id, brand_id,
       description, health_benefits, base_price, quantity, discount_type, discount_value, status)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      RETURNING *
      `,
      [
        body.name,
        slug,
        body.sku,
        body.item_code,
        body.country_id,
        body.category_id,
        body.subcategory_id,
        body.brand_id,
        body.description,
        body.health_benefits,
        body.base_price,
        9999, //body.quantity,
        body.discount_type,
        body.discount_value,
        body.status ?? 1,
      ],
    );

    const productId = product.rows[0].id;

    // ---------------- Countries (MULTI) ----------------

    if (body.country_ids?.length) {
      const values = body.country_ids
        .map((_: any, i: number) => `($1, $${i + 2})`)
        .join(",");

      await client.query(
        `INSERT INTO store_product_countries (product_id, country_id)
         VALUES ${values}`,
        [productId, ...body.country_ids],
      );
    }

    // ---------------- B2C Price ----------------
    await client.query(
      `
      INSERT INTO store_product_prices
      (product_id, customer_type, min_quantity, price)
      VALUES ($1,'B2C',1,$2)
      `,
      [productId, body.price],
    );

    // ---------------- B2B Tier Prices ----------------
    if (body.b2b_prices?.length) {
      for (const tier of body.b2b_prices) {
        await client.query(
          `
          INSERT INTO store_product_prices
          (product_id, customer_type, min_quantity, price)
          VALUES ($1,'B2B',$2,$3)
          `,
          [productId, tier.min_quantity, tier.price],
        );
      }
    }

    await client.query("COMMIT");

    return NextResponse.json(product.rows[0], { status: 201 });
  } catch (e: any) {
    await client.query("ROLLBACK");
    return NextResponse.json(
      {
        error: "Failed to create product",
        detail: e.message,
        code: e.code,
      },
      { status: 500 },
    );
  } finally {
    client.release();
  }
}
// ------------------------------------
//    DELETE (remove Product)
// ------------------------------------
export async function DELETE(req: NextRequest) {
  await requirePlatformAdmin();

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");

  console.log("delete id === ", id);

  if (!id) {
    return NextResponse.json({ error: "Product ID required" }, { status: 400 });
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await pool.query(
      "DELETE FROM store_order_items WHERE product_id =$1 RETURNING *",
      [id],
    );

    await pool.query(
      "DELETE FROM store_product_prices WHERE product_id =$1 RETURNING *",
      [id],
    );

    const result = await pool.query(
      "DELETE FROM store_products WHERE id=$1 RETURNING *",
      [id],
    );

    if (!result.rows.length) {
      return NextResponse.json({ error: "Product not found" }, { status: 404 });
    }

    await client.query("COMMIT");

    return NextResponse.json({
      message: "Product deleted successfully",
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Failed to delete Product" },
      { status: 500 },
    );
  }
} */



