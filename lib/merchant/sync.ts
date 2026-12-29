import {
  deleteMerchantProduct,
  getAccessToken,
  getMissingMerchantConfig,
  hasMerchantConfig,
  pushMerchantProduct,
} from "@/lib/merchant/client";
import {
  getNlMerchantProducts,
  lookupMerchantProductById,
} from "@/lib/merchant/price";

function merchantErrorMessage(error: unknown) {
  if (error instanceof Error) return error.message;
  return String(error);
}

function logMerchantFailure(action: string, detail: string, error?: unknown) {
  if (error !== undefined) {
    console.error(`[merchant] ${action} failed: ${detail}`, merchantErrorMessage(error), error);
    return;
  }
  console.error(`[merchant] ${action} failed: ${detail}`);
}

function logMerchantSkip(action: string, detail: string) {
  console.error(`[merchant] ${action} skipped: ${detail}`);
}

function requireMerchantConfig(action: string) {
  if (hasMerchantConfig()) return true;

  const missing = getMissingMerchantConfig();
  logMerchantFailure(
    action,
    missing.length
      ? `missing env ${missing.join(", ")}`
      : "Merchant Center config is missing",
  );
  return false;
}

/** Sync NL products to Merchant Center. Does not change store prices. */
export async function syncMerchantPrices() {
  if (!requireMerchantConfig("bulk sync")) {
    throw new Error("Merchant Center config is missing");
  }

  const products = await getNlMerchantProducts();
  const accessToken = await getAccessToken();

  let updated = 0;
  const errors: string[] = [];

  for (const product of products) {
    try {
      await pushMerchantProduct({ accessToken, product });
      updated += 1;
    } catch (error: any) {
      const message = error?.message || String(error);
      errors.push(message);
      logMerchantFailure("bulk sync", product.offerId, error);
    }
  }

  if (errors.length) {
    console.error(
      `[merchant] bulk sync finished with ${errors.length} failure(s) out of ${products.length}`,
    );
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
  const lookup = await lookupMerchantProductById(productId);

  // Inactive or incomplete products should not stay listed
  if (!lookup.ok) {
    logMerchantSkip(
      "product add/update",
      `${productId}: ${lookup.reason}`,
    );
    await removeOneMerchantProduct(productId);
    return;
  }

  if (lookup.product.status !== 1) {
    logMerchantSkip(
      "product add/update",
      `${productId}: product status is ${lookup.product.status}, not active`,
    );
    await removeOneMerchantProduct(productId);
    return;
  }

  const accessToken = await getAccessToken();
  await pushMerchantProduct({ accessToken, product: lookup.product });
}

/** Delete one Product-ID from Merchant Center. */
export async function removeOneMerchantProduct(offerId: string) {
  const id = String(offerId || "").trim();
  if (!id) {
    logMerchantSkip("product delete", "product id is missing");
    return;
  }

  const accessToken = await getAccessToken();
  await deleteMerchantProduct({ accessToken, offerId: id });
}

/** Safe wrapper: admin product save must succeed even if Google fails. */
export async function syncOneMerchantProductSafe(productId: string) {
  if (!requireMerchantConfig("product add/update")) return;

  try {
    await syncOneMerchantProduct(productId);
  } catch (error) {
    logMerchantFailure("product add/update", productId, error);
  }
}

export async function removeOneMerchantProductSafe(offerId: string) {
  if (!requireMerchantConfig("product delete")) return;

  try {
    await removeOneMerchantProduct(offerId);
  } catch (error) {
    logMerchantFailure("product delete", offerId, error);
  }
}

export async function syncManyMerchantProductsSafe(productIds: string[]) {
  if (!requireMerchantConfig("bulk product sync")) return;
  if (productIds.length === 0) return;

  for (const productId of productIds) {
    await syncOneMerchantProductSafe(String(productId));
  }
}
