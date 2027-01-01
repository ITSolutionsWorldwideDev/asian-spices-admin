import type { OrderOffer } from "@/lib/orders/order-discounts";

export type BundleOrderItem = {
  product_id?: string | null;
  quantity: number;
  price?: number | string | null;
  offer_label?: string;
};

export type OrderBundleGroup<T extends BundleOrderItem> = {
  key: string;
  name: string;
  quantity: number;
  unitPrice: number;
  offerLabel: string;
  items: T[];
};

export type GroupedOrderItems<T extends BundleOrderItem> = {
  bundles: OrderBundleGroup<T>[];
  items: T[];
};

function itemKey(item: BundleOrderItem, index: number) {
  return String(item.product_id || `item-${index}`);
}

function bundleIds(offer: OrderOffer) {
  const ids = offer.order_product_ids?.length
    ? offer.order_product_ids
    : offer.product_ids;
  return [...new Set(ids.map((id) => String(id)))];
}

function bundleUnitPrice<T extends BundleOrderItem>(
  offer: OrderOffer,
  items: T[],
) {
  if (offer.deal_price != null && Number(offer.deal_price) >= 0) {
    return Number(offer.deal_price);
  }

  const together = items.reduce(
    (sum, item) => sum + Number(item.price || 0),
    0,
  );
  return Math.max(0, together - Number(offer.amount || 0));
}

function withoutBundleOffer(label: string | undefined, offerName: string) {
  if (!label || label === "—") return "—";
  const next = label
    .split(", ")
    .filter((part) => !part.startsWith(offerName))
    .join(", ");
  return next || "—";
}

export function groupOrderItemsByBundles<T extends BundleOrderItem>(
  items: T[],
  offers: OrderOffer[] | null | undefined,
): GroupedOrderItems<T> {
  const remaining = new Map<string, number>();
  const byProduct = new Map<string, T>();

  items.forEach((item, index) => {
    const key = itemKey(item, index);
    byProduct.set(key, item);
    remaining.set(key, (remaining.get(key) || 0) + Number(item.quantity || 0));
  });

  const bundles: OrderBundleGroup<T>[] = [];
  const bundleOffers = (offers || []).filter(
    (offer) => offer.rule_type === "bundle",
  );

  for (const offer of bundleOffers) {
    const productIds = bundleIds(offer);
    if (productIds.length < 2) continue;
    if (productIds.some((id) => (remaining.get(id) || 0) < 1)) continue;
    if (productIds.some((id) => !byProduct.has(id))) continue;

    const quantity = Math.min(
      ...productIds.map((id) => remaining.get(id) || 0),
    );
    if (quantity < 1) continue;

    const bundleItems = productIds
      .map((id) => byProduct.get(id))
      .filter((item): item is T => Boolean(item))
      .map((item) => ({ ...item, quantity }));

    bundles.push({
      key: String(offer.rule_id || offer.rule_name),
      name: offer.rule_name || "Bundle",
      quantity,
      unitPrice: bundleUnitPrice(offer, bundleItems),
      offerLabel: offer.rule_name || "Bundle",
      items: bundleItems,
    });

    for (const id of productIds) {
      remaining.set(id, (remaining.get(id) || 0) - quantity);
    }
  }

  const leftover: T[] = [];
  items.forEach((item, index) => {
    const key = itemKey(item, index);
    const quantity = remaining.get(key) || 0;
    if (quantity < 1) return;

    let offerLabel = item.offer_label;
    for (const bundle of bundles) {
      offerLabel = withoutBundleOffer(offerLabel, bundle.name);
    }

    leftover.push({ ...item, quantity, offer_label: offerLabel });
  });

  return { bundles, items: leftover };
}
