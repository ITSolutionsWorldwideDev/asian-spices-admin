// app/api/products/[id]/route.ts

import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";
import {
  findProductCodeConflict,
  normalizeProductCode,
  uniqueViolationResponse,
} from "@/lib/products/uniqueCodes";
import {
  allocateUniqueProductSlug,
  resolveBrandNameForSlug,
} from "@/lib/products/product-slug";
import {
  parseNutrition,
  validateProductContent,
} from "@/lib/validations/productContent";
import {
  resolveInfoSections,
  saveProductContent,
} from "@/lib/products/productContent";
import {
  removeOneMerchantProductSafe,
  syncOneMerchantProductSafe,
} from "@/lib/merchant/sync";

const DEFAULT_STORE_ID = "afef3fd5-c31a-440a-ae56-99eca0b24359";

/* ------------------ GET (Single Product) ------------------ */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const { id } = await params;

  const product = await pool.query(`SELECT * FROM store_products WHERE id = $1`, [id]);
  if (!product.rows.length) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const countries = await pool.query(`SELECT country_id FROM store_product_countries WHERE product_id = $1`, [id]);
  const country_ids = countries.rows.map((c: { country_id: string | number }) => c.country_id);
  const prices = await pool.query(`SELECT * FROM store_product_prices WHERE product_id = $1`, [id]);
  const images = await pool.query(`SELECT * FROM store_product_images WHERE product_id = $1`, [id]);
  
  const assignedStores = await pool.query(
    `SELECT sp.id AS assignment_id, sp.product_id, s.id, s.name, sp.price
     FROM store_product_catalog AS sp
     LEFT JOIN stores AS s ON s.id = sp.store_id
     WHERE sp.product_id = $1`,
    [id]
  );

  const row = product.rows[0];
  return NextResponse.json({
    ...row,
    // Prefer info_sections JSON (keeps links); fall back to field1–field5 label/value
    info_sections: resolveInfoSections(row.info_sections, row),
    nutrition: parseNutrition(row.nutrition).items,
    prices: prices.rows,
    images: images.rows,
    country_ids,
    assignedStores: assignedStores.rows,
  });
}

/* ------------------ PUT (Update Product) ------------------ */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  await requirePlatformAdmin();
  const client = await pool.connect();
  const { id } = await params;

  try {
    await client.query("BEGIN");
    const body = await req.json();
    const sku = normalizeProductCode(body.sku);
    const itemCode = normalizeProductCode(body.item_code);

    const content = validateProductContent(body);
    if (!content.ok) {
      await client.query("ROLLBACK");
      return NextResponse.json({ error: content.error }, { status: 400 });
    }

    if (!sku || !itemCode) {
      await client.query("ROLLBACK");
      return NextResponse.json(
        { error: !sku ? "SKU is required" : "Item code is required" },
        { status: 400 },
      );
    }

    const conflict = await findProductCodeConflict(client, {
      sku,
      item_code: itemCode,
      excludeId: id,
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
      id,
      brandName,
    );

    const oldProduct = await client.query(
      `SELECT sku FROM store_products WHERE id = $1`,
      [id],
    );
    const oldSku = String(oldProduct.rows[0]?.sku || "").trim();

    const product = await client.query(
      `
      UPDATE store_products SET
        name=$1, slug=$2, sku=$3, item_code=$4, category_id=$5, subcategory_id=$6, brand_id=$7,
        description=$8, base_price=$9, quantity=$10, discount_type=$11, discount_value=$12,
        status=$13, health_benefits=$14, sale_price=$15, purchase_price=$16, customer_type=$17, 
        promo_code=$18, weight=$19, country_id=$20, country_of_origin=$21, updated_at=NOW()
      WHERE id=$22
      RETURNING *
      `,
      [
        body.name,
        slug,
        sku,
        itemCode,
        body.category_id,
        body.subcategory_id,
        body.brand_id,
        body.description,
        body.base_price,
        Number.isFinite(Number(body.quantity)) && Number(body.quantity) >= 1
          ? Number(body.quantity)
          : 99999,
        body.discount_type || null,
        body.discount_value || null,
        body.status ?? 1,
        body.health_benefits,
        body.sale_price || null,
        body.purchase_price || null,
        body.customer_type || "B2C",
        body.promo_code || null,
        weight,
        body.country_id || null,
        body.country_of_origin || null,
        id,
      ]
    );

    await saveProductContent(client, id, content.value);

    // Sync multi-countries
    await client.query(`DELETE FROM store_product_countries WHERE product_id = $1`, [id]);
    if (body.country_ids?.length) {
      const values = body.country_ids.map((_: any, i: number) => `($1, $${i + 2})`).join(",");
      await client.query(
        `INSERT INTO store_product_countries (product_id, country_id) VALUES ${values}`,
        [id, ...body.country_ids]
      );
    }

    // Sync discounts
    await client.query(`DELETE FROM store_product_discount WHERE product_id = $1`, [id]);
    if (body.discount_type || body.promo_code) {
      await client.query(
        `INSERT INTO store_product_discount (product_id, customer_type, discount_type, discount_value, promo_code, status)
         VALUES ($1, $2, $3, $4, $5, 1)`,
        [id, body.customer_type || "B2C", body.discount_type || null, body.discount_value || null, body.promo_code || null]
      );
    }

    // Sync core prices matrix
    await client.query(`DELETE FROM store_product_prices WHERE product_id = $1`, [id]);
    await client.query(
      `INSERT INTO store_product_prices (product_id, customer_type, min_quantity, price) VALUES ($1, $2, 1, $3)`,
      [id, body.customer_type || "B2C", body.base_price]
    );

    if (body.customer_type === "B2B" && body.b2b_prices?.length) {
      for (const tier of body.b2b_prices) {
        await client.query(
          `INSERT INTO store_product_prices (product_id, customer_type, min_quantity, price) VALUES ($1, 'B2B', $2, $3)`,
          [id, tier.min_quantity, tier.price]
        );
      }
    }

    // Automatically update price in Asian Spices Head Office store only
    await client.query(
      `
      UPDATE store_product_catalog
      SET price = COALESCE($1::numeric, 0),
          quantity = COALESCE($2::integer, quantity),
          updated_at = NOW()
      WHERE product_id = $3
        AND store_id = $4
      `,
      [
        body.base_price,
        body.quantity !== undefined && body.quantity !== null && !isNaN(Number(body.quantity))
          ? Number(body.quantity)
          : null,
        id,
        DEFAULT_STORE_ID,
      ],
    );

    // Assign to any newly selected stores (does not remove existing assignments)
    const storeIds: string[] = Array.isArray(body.store_ids)
      ? body.store_ids.filter(Boolean)
      : [];
    if (storeIds.length > 0) {
      const priceRow = await client.query(
        `SELECT base_price, quantity FROM store_products WHERE id = $1`,
        [id],
      );
      const basePrice = priceRow.rows[0]?.base_price ?? body.base_price ?? 0;
      const qty = priceRow.rows[0]?.quantity ?? body.quantity ?? 0;
      await client.query(
        `
        INSERT INTO store_product_catalog (store_id, product_id, price, quantity, status)
        SELECT s.id, $1, COALESCE($2::numeric, 0), COALESCE($3::integer, 0), 1
        FROM unnest($4::uuid[]) AS s(id)
        ON CONFLICT (store_id, product_id) DO NOTHING
        `,
        [id, basePrice, qty, storeIds],
      );
    }

    await client.query("COMMIT");

    // If SKU changed, remove the old Merchant Center id first
    if (oldSku && oldSku !== sku) {
      await removeOneMerchantProductSafe(oldSku);
    }
    await syncOneMerchantProductSafe(String(id));

    return NextResponse.json(product.rows[0], { status: 200 });
  } catch (e: any) {
    await client.query("ROLLBACK");
    console.error(e);
    if (e.code === "23505") {
      return NextResponse.json(uniqueViolationResponse(e.constraint), { status: 409 });
    }
    return NextResponse.json({ error: "Failed to update product specs", detail: e.message }, { status: 500 });
  } finally {
    client.release();
  }
}

/* import { NextRequest, NextResponse } from "next/server";
import { getCurrentStoreAPI, requireStorePermission } from "@/lib/auth/guards";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";

// ------------------ GET (Single Product) ------------------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // await requireStorePermission(PERMISSIONS.MANAGE_PRODUCTS);
  // const store = await getCurrentStoreAPI(req);
  await requirePlatformAdmin();

  const { id } = await params;

  const product = await pool.query(
    `
    SELECT * FROM store_products
    WHERE id = $1
    `,
    [id],
  );

  if (!product.rows.length)
    return NextResponse.json({ error: "Not found" }, { status: 404 });

  const countries = await pool.query(
    `SELECT country_id FROM store_product_countries WHERE product_id = $1`,
    [id],
  );

  // const country_ids = countries.rows.map((c) => c.country_id);

  const country_ids = countries.rows.map(
    (c: { country_id: string | number }) => c.country_id,
  );

  const prices = await pool.query(
    `SELECT * FROM store_product_prices WHERE product_id=$1`,
    [id],
  );

  const images = await pool.query(
    `SELECT * FROM store_product_images WHERE product_id=$1`,
    [id],
  );

  const assignedStores = await pool.query(
    ` SELECT sp.product_id, s.id, s.name 
      FROM store_product_catalog AS sp
      LEFT JOIN stores AS s ON s.id = sp.store_id 
      WHERE sp.product_id=$1`,
    [id],
  );

  return NextResponse.json({
    ...product.rows[0],
    prices: prices.rows,
    images: images.rows,
    country_ids: country_ids,
    assignedStores: assignedStores.rows,
  });
}

// ------------------ PUT (Update Product) ------------------
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  // await requireStorePermission(PERMISSIONS.MANAGE_PRODUCTS);
  // const store = await getCurrentStoreAPI(req);
  await requirePlatformAdmin();

  const client = await pool.connect();
  const { id } = await params;

  try {
    await client.query("BEGIN");

    const body = await req.json();
    const brandName = await resolveBrandNameForSlug(client, body.brand_id);
    const slug = await allocateUniqueProductSlug(
      client,
      body.slug || body.name,
      id,
      brandName,
    );

    const product = await client.query(
      `
      UPDATE store_products SET
        name=$1,
        slug=$2,
        sku=$3,
        item_code=$4,
        category_id=$5,
        subcategory_id=$6,
        brand_id=$7,
        description=$8,
        base_price=$9,
        quantity=$10,
        discount_type=$11,
        discount_value=$12,
        status=$13,
        health_benefits=$14,
        updated_at=NOW()
      WHERE id=$15
      RETURNING *
      `,
      [
        body.name,
        slug,
        body.sku,
        body.item_code,
        body.category_id,
        body.subcategory_id,
        body.brand_id,
        body.description,
        body.base_price,
        9999, //body.quantity,
        body.discount_type,
        body.discount_value,
        body.status ?? 1,
        body.health_benefits,
        id,
      ],
    );

    // ---------------- Countries (MULTI) ----------------

    // delete old
    await client.query(
      `DELETE FROM store_product_countries WHERE product_id = $1`,
      [id],
    );

    // insert new
    if (body.country_ids?.length) {
      const values = body.country_ids
        .map((_: any, i: number) => `($1, $${i + 2})`)
        .join(",");

      await client.query(
        `INSERT INTO store_product_countries (product_id, country_id)
         VALUES ${values}`,
        [id, ...body.country_ids],
      );
    }

    // Remove old prices
    await client.query(`DELETE FROM store_product_prices WHERE product_id=$1`, [
      id,
    ]);

    // Reinsert B2C
    await client.query(
      `
      INSERT INTO store_product_prices
      (product_id, customer_type, min_quantity, price)
      VALUES ($1,'B2C',1,$2)
      `,
      [id, body.price],
    );

    // Reinsert B2B
    if (body.b2b_prices?.length) {
      for (const tier of body.b2b_prices) {
        await client.query(
          `
          INSERT INTO store_product_prices
          (product_id, customer_type, min_quantity, price)
          VALUES ($1,'B2B',$2,$3)
          `,
          [id, tier.min_quantity, tier.price],
        );
      }
    }

    await client.query("COMMIT");

    return NextResponse.json(product.rows[0], { status: 201 });

    // return NextResponse.json(product.rows[0],{ success: true });
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
} */
