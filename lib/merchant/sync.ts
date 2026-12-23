import {
  deleteMerchantProduct,
  getAccessToken,
  hasMerchantConfig,
  pushMerchantProduct,
} from "@/lib/merchant/client";
import {
  getMerchantProductById,
  getNlMerchantProducts,
} from "@/lib/merchant/price";
import { pool } from "@/core/db";

/** Sync NL products to Merchant Center. Does not change store prices. */
export async function syncMerchantPrices() {
  const products = await getNlMerchantProducts();
  const accessToken = await getAccessToken();

  let updated = 0;
  const errors: string[] = [];

  for (const product of products) {
    try {
      await pushMerchantProduct({ accessToken, product });
      updated += 1;
    } catch (error: any) {
      errors.push(error?.message || String(error));
    }
  }

  return {
    total: products.length,
    updated,
    failed: errors.length,
    errors: errors.slice(0, 20),
  };
}

/** Create or update one product in Merchant Center after admin save. */
export async function syncOneMerchantProduct(productId: string) {
  const product = await getMerchantProductById(productId);

  // Inactive or incomplete products should not stay listed
  if (!product || product.status !== 1) {
    const skuResult = await pool.query(
      `SELECT sku FROM store_products WHERE id = $1`,
      [productId],
    );
    const sku = String(skuResult.rows[0]?.sku || "").trim();
    if (sku) await removeOneMerchantProduct(sku);
    return;
  }

  const accessToken = await getAccessToken();
  await pushMerchantProduct({ accessToken, product });
}

/** Delete one SKU from Merchant Center. */
export async function removeOneMerchantProduct(offerId: string) {
  const sku = String(offerId || "").trim();
  if (!sku) return;

  const accessToken = await getAccessToken();
  await deleteMerchantProduct({ accessToken, offerId: sku });
}

/** Safe wrapper: admin product save must succeed even if Google fails. */
export async function syncOneMerchantProductSafe(productId: string) {
  if (!hasMerchantConfig()) return;

  try {
    await syncOneMerchantProduct(productId);
  } catch (error) {
    console.error("Merchant product sync failed:", productId, error);
  }
}

export async function removeOneMerchantProductSafe(offerId: string) {
  if (!hasMerchantConfig()) return;

  try {
    await removeOneMerchantProduct(offerId);
  } catch (error) {
    console.error("Merchant product delete failed:", offerId, error);
  }
}

export async function syncManyMerchantProductsSafe(productIds: string[]) {
  if (!hasMerchantConfig() || productIds.length === 0) return;

  for (const productId of productIds) {
    await syncOneMerchantProductSafe(String(productId));
  }
}
