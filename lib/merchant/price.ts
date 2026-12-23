import { pool } from "@/core/db";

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
