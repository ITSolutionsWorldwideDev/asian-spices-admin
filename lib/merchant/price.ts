import { pool } from "@/core/db";
import { toCleanImageUrl } from "@/lib/media/toCleanImageUrl";
import type { MerchantProductInput } from "@/lib/merchant/client";

type TaxRule = {
  category_id: string | null;
  tax_rate: string;
};

export type MerchantProductPrice = {
  offerId: string;
  /** Regular VAT-inclusive price shown on the product page */
  price: number;
  /** Sale VAT-inclusive price, only when the page shows a real sale */
  salePrice: number | null;
};

export type MerchantProduct = MerchantProductInput & {
  productId: string;
  status: number;
};

export type MerchantProductLookup =
  | { ok: true; product: MerchantProduct }
  | { ok: false; reason: string; status?: number };

/** Same VAT rule as the storefront: category → global → 21%. */
function resolveTaxRate(taxRules: TaxRule[], categoryId?: string | null) {
  const matching = taxRules.find(
    (rule) =>
      rule.category_id != null &&
      categoryId &&
      String(rule.category_id) === String(categoryId),
  );
  if (matching) {
    const rate = parseFloat(matching.tax_rate);
    if (Number.isFinite(rate)) return rate / 100;
  }

  const global = taxRules.find((rule) => rule.category_id === null);
  if (global) {
    const rate = parseFloat(global.tax_rate);
    if (Number.isFinite(rate)) return rate / 100;
  }

  return 0.21;
}

/**
 * Same payable price as the product detail page:
 * lowest NL partner offer + VAT (and public sale/discount if any).
 */
function getStorefrontPrices(product: any, taxRate: number) {
  const basePrice = Number(product.base_price || 0);
  const salePriceRaw =
    product.sale_price !== undefined && product.sale_price !== null
      ? Number(product.sale_price)
      : null;
  const offeredPrice =
    product.min_offered_price != null ? Number(product.min_offered_price) : null;

  const hasCatalogSale =
    salePriceRaw !== null &&
    !Number.isNaN(salePriceRaw) &&
    basePrice > 0 &&
    salePriceRaw < basePrice;

  const discountValue = Number(product.discount_value);
  const discountType = String(product.discount_type || "").toLowerCase();
  const hasDiscountMeta =
    product.discount_value != null &&
    !Number.isNaN(discountValue) &&
    discountValue > 0;

  let currentPrice = 0;
  let originalPrice: number | null = null;

  if (offeredPrice != null && !Number.isNaN(offeredPrice)) {
    if (hasCatalogSale) {
      currentPrice = Math.min(offeredPrice, salePriceRaw!);
      originalPrice = basePrice > currentPrice ? basePrice : null;
    } else {
      currentPrice = offeredPrice;
      if (hasDiscountMeta) {
        if (
          (discountType === "percentage" || discountType === "bulk") &&
          discountValue < 100
        ) {
          originalPrice = currentPrice / (1 - discountValue / 100);
        } else if (discountType === "fixed") {
          originalPrice = currentPrice + discountValue;
        } else if (basePrice > currentPrice) {
          originalPrice = basePrice;
        }
      }
    }
  }

  if (originalPrice != null) {
    originalPrice = Number(originalPrice.toFixed(2));
    if (originalPrice <= currentPrice) originalPrice = null;
  }

  if (
    currentPrice > 0 &&
    hasDiscountMeta &&
    basePrice > 0 &&
    (discountType === "fixed" ||
      ((discountType === "percentage" || discountType === "bulk") &&
        discountValue < 100))
  ) {
    const baseWithTax = Number((basePrice * (1 + taxRate)).toFixed(2));
    originalPrice = baseWithTax;
    currentPrice =
      discountType === "fixed"
        ? Number(Math.max(0, baseWithTax - discountValue).toFixed(2))
        : Number((baseWithTax * (1 - discountValue / 100)).toFixed(2));
  } else {
    if (currentPrice > 0) {
      currentPrice = Number((currentPrice * (1 + taxRate)).toFixed(2));
    }
    if (originalPrice != null) {
      originalPrice = Number((originalPrice * (1 + taxRate)).toFixed(2));
    }
  }

  return { currentPrice, originalPrice };
}

/** Load NL products that have a partner offer and a SKU. */
export async function getNlMerchantPrices(): Promise<MerchantProductPrice[]> {
  const taxResult = await pool.query<TaxRule>(
    `SELECT category_id, tax_rate
     FROM platform_tax_rules
     WHERE country_code = 'NL' AND is_active = true`,
  );
  const taxRules = taxResult.rows;

  const products = await pool.query(
    `
      SELECT
        p.sku,
        p.base_price,
        p.sale_price,
        p.discount_type,
        p.discount_value,
        p.category_id,
        cat.min_offered_price
      FROM store_products p
      INNER JOIN (
        SELECT spc.product_id, MIN(spc.price) AS min_offered_price
        FROM store_product_catalog spc
        INNER JOIN store_settings ss ON ss.store_id = spc.store_id
        WHERE ss.country_code = 'NL' AND spc.status = 1
        GROUP BY spc.product_id
      ) cat ON cat.product_id = p.id
      WHERE p.status = 1
        AND p.sku IS NOT NULL
        AND TRIM(p.sku) <> ''
    `,
  );

  const rows: MerchantProductPrice[] = [];

  for (const product of products.rows) {
    const taxRate = resolveTaxRate(taxRules, product.category_id);
    const { currentPrice, originalPrice } = getStorefrontPrices(
      product,
      taxRate,
    );

    if (!(currentPrice > 0)) continue;

    const hasSale = originalPrice != null && originalPrice > currentPrice;
    rows.push({
      offerId: String(product.sku).trim(),
      price: hasSale ? originalPrice! : currentPrice,
      salePrice: hasSale ? currentPrice : null,
    });
  }

  return rows;
}

function getSiteUrl() {
  const siteUrl =
    process.env.GOOGLE_MERCHANT_SITE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://asianspices.online";
  return siteUrl.replace(/\/+$/, "");
}

function toPlainText(value: unknown) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toProductLink(product: any) {
  const segment =
    String(product.subcategory_slug || "").trim() ||
    String(product.category_slug || "").trim() ||
    "products";
  const slug = String(product.slug || "").trim();
  return `${getSiteUrl()}/${segment}/${slug}`.replace(/([^:]\/)\/+/g, "$1");
}

function toImageLink(product: any) {
  const raw = String(product.image_url || "").trim();
  if (!raw) return "";

  const cleaned = toCleanImageUrl(raw, product.image_name, getSiteUrl());
  if (cleaned.startsWith("http")) return cleaned;
  return `${getSiteUrl()}${cleaned.startsWith("/") ? "" : "/"}${cleaned}`;
}

async function loadTaxRules() {
  const taxResult = await pool.query<TaxRule>(
    `SELECT category_id, tax_rate
     FROM platform_tax_rules
     WHERE country_code = 'NL' AND is_active = true`,
  );
  return taxResult.rows;
}

const merchantProductSelect = `
  SELECT
    p.id,
    p.name,
    p.slug,
    p.sku,
    p.description,
    p.status,
    p.quantity,
    p.base_price,
    p.sale_price,
    p.discount_type,
    p.discount_value,
    p.category_id,
    c.slug AS category_slug,
    sc.slug AS subcategory_slug,
    b.name AS brand,
    cat.min_offered_price,
    cat.total_available_stock,
    img.image_url,
    img.image_name
  FROM store_products p
  LEFT JOIN store_categories c ON c.id = p.category_id
  LEFT JOIN store_subcategories sc ON sc.id = p.subcategory_id
  LEFT JOIN store_brands b ON b.brand_id = p.brand_id
  LEFT JOIN (
    SELECT
      spc.product_id,
      MIN(spc.price) AS min_offered_price,
      SUM(spc.quantity) AS total_available_stock
    FROM store_product_catalog spc
    INNER JOIN store_settings ss ON ss.store_id = spc.store_id
    WHERE ss.country_code = 'NL' AND spc.status = 1
    GROUP BY spc.product_id
  ) cat ON cat.product_id = p.id
  LEFT JOIN LATERAL (
    SELECT
      COALESCE(
        CASE WHEN pi.url LIKE 'http%' THEN pi.url END,
        m.file_url
      ) AS image_url,
      m.file_name AS image_name
    FROM store_product_images pi
    LEFT JOIN media m ON m.media_id::text = pi.url
    WHERE pi.product_id = p.id
    ORDER BY pi.is_primary DESC, pi.id ASC
    LIMIT 1
  ) img ON true
`;

function getMerchantSkipReason(product: any, taxRules: TaxRule[]): string | null {
  const productId = String(product.id || "").trim();
  const sku = String(product.sku || "").trim();
  if (!productId) return "product id is missing";
  if (!sku) return "SKU is missing";

  const taxRate = resolveTaxRate(taxRules, product.category_id);
  const { currentPrice } = getStorefrontPrices(product, taxRate);
  if (!(currentPrice > 0)) {
    return "no active NL store price, so Merchant Center price is 0";
  }

  const title = String(product.name || "").trim();
  if (!title) return "product title is missing";
  if (!String(product.slug || "").trim()) return "product slug is missing";
  if (!toImageLink(product)) return "product image is missing";

  return null;
}

function mapMerchantProduct(
  product: any,
  taxRules: TaxRule[],
): MerchantProduct | null {
  if (getMerchantSkipReason(product, taxRules)) return null;

  const productId = String(product.id || "").trim();
  const sku = String(product.sku || "").trim();
  const taxRate = resolveTaxRate(taxRules, product.category_id);
  const { currentPrice, originalPrice } = getStorefrontPrices(product, taxRate);
  const title = String(product.name || "").trim();
  const link = toProductLink(product);
  const imageLink = toImageLink(product);
  const stock = Number(product.total_available_stock ?? product.quantity ?? 0);
  const hasSale = originalPrice != null && originalPrice > currentPrice;

  return {
    productId,
    status: Number(product.status),
    offerId: productId,
    sku,
    title,
    description: toPlainText(product.description) || title,
    link,
    imageLink,
    availability: stock > 0 ? "IN_STOCK" : "OUT_OF_STOCK",
    price: hasSale ? originalPrice! : currentPrice,
    salePrice: hasSale ? currentPrice : null,
    brand: product.brand ? String(product.brand) : null,
  };
}

/** Load one product for Merchant Center create/update. */
export async function getMerchantProductById(
  productId: string,
): Promise<MerchantProduct | null> {
  const lookup = await lookupMerchantProductById(productId);
  return lookup.ok ? lookup.product : null;
}

/** Same as getMerchantProductById, but also explains why a product was skipped. */
export async function lookupMerchantProductById(
  productId: string,
): Promise<MerchantProductLookup> {
  const taxRules = await loadTaxRules();
  const result = await pool.query(`${merchantProductSelect} WHERE p.id = $1`, [
    productId,
  ]);
  if (!result.rows.length) {
    return { ok: false, reason: "product was not found in the database" };
  }

  const row = result.rows[0];
  const skipReason = getMerchantSkipReason(row, taxRules);
  if (skipReason) {
    return {
      ok: false,
      reason: skipReason,
      status: Number(row.status),
    };
  }

  const product = mapMerchantProduct(row, taxRules);
  if (!product) {
    return { ok: false, reason: "product could not be prepared for Merchant Center" };
  }

  return { ok: true, product };
}

/** Load active NL products that can be sent to Merchant Center. */
export async function getNlMerchantProducts(): Promise<MerchantProduct[]> {
  const taxRules = await loadTaxRules();
  const result = await pool.query(
    `${merchantProductSelect}
     WHERE p.status = 1
       AND p.sku IS NOT NULL
       AND TRIM(p.sku) <> ''
       AND cat.min_offered_price IS NOT NULL`,
  );

  const rows: MerchantProduct[] = [];
  for (const product of result.rows) {
    const mapped = mapMerchantProduct(product, taxRules);
    if (mapped) rows.push(mapped);
  }
  return rows;
}
