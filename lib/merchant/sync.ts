import { getAccessToken, pushMerchantPrice } from "@/lib/merchant/client";
import { getNlMerchantPrices } from "@/lib/merchant/price";

/** Sync NL VAT-inclusive prices to Merchant Center. Does not change store prices. */
export async function syncMerchantPrices() {
  const products = await getNlMerchantPrices();
  const accessToken = await getAccessToken();

  let updated = 0;
  const errors: string[] = [];

  for (const product of products) {
    try {
      await pushMerchantPrice({
        accessToken,
        offerId: product.offerId,
        price: product.price,
        salePrice: product.salePrice,
      });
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
