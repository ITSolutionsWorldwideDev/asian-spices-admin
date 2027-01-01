import { pool } from "@/core/db";

export type OrderOffer = {
  rule_id: string | null;
  rule_name: string;
  rule_type: string;
  amount: number;
  deal_price: number | null;
  target_scope: string | null;
  product_ids: string[];
  order_product_ids: string[];
  category_ids: string[];
};

type OfferItem = {
  product_id?: string | null;
  category_id?: string | null;
  price?: number | string | null;
  offer_label?: string;
};

/** Load saved offers for one order. Returns [] if the table is missing. */
export async function getOrderOffers(orderId: string): Promise<OrderOffer[]> {
  if (!orderId) return [];

  try {
    const result = await pool.query(
      `SELECT d.rule_id, d.rule_name, d.rule_type, d.amount, r.deal_price
       FROM store_order_discounts d
       LEFT JOIN discount_rules r ON r.id = d.rule_id
       WHERE d.order_id = $1
       ORDER BY d.created_at ASC`,
      [orderId],
    );

    const offers: OrderOffer[] = result.rows.map((row) => ({
      rule_id: row.rule_id || null,
      rule_name: row.rule_name || "Offer",
      rule_type: row.rule_type || "offer",
      amount: Number(row.amount) || 0,
      deal_price: row.deal_price == null ? null : Number(row.deal_price),
      target_scope: null,
      product_ids: [],
      order_product_ids: [],
      category_ids: [],
    }));

    return attachOfferTargets(offers);
  } catch (error: any) {
    console.error("[Order offers] load skipped", error);
    return [];
  }
}

async function attachOfferTargets(offers: OrderOffer[]): Promise<OrderOffer[]> {
  const ruleIds = [
    ...new Set(offers.map((offer) => offer.rule_id).filter(Boolean)),
  ] as string[];

  if (!ruleIds.length) return offers;

  try {
    const rules = await pool.query(
      `SELECT id, target_scope
       FROM discount_rules
       WHERE id = ANY($1::uuid[])`,
      [ruleIds],
    );
    const targets = await pool.query(
      `SELECT rule_id, product_id, category_id
       FROM discount_rule_targets
       WHERE rule_id = ANY($1::uuid[])`,
      [ruleIds],
    );

    const scopeByRule = new Map(
      rules.rows.map((row) => [String(row.id), String(row.target_scope || "all")]),
    );
    const productsByRule = new Map<string, string[]>();
    const categoriesByRule = new Map<string, string[]>();

    for (const row of targets.rows) {
      const ruleId = String(row.rule_id);
      if (row.product_id) {
        const list = productsByRule.get(ruleId) || [];
        list.push(String(row.product_id));
        productsByRule.set(ruleId, list);
      }
      if (row.category_id) {
        const list = categoriesByRule.get(ruleId) || [];
        list.push(String(row.category_id));
        categoriesByRule.set(ruleId, list);
      }
    }

    return offers.map((offer) => {
      if (!offer.rule_id) return offer;
      return {
        ...offer,
        target_scope: scopeByRule.get(offer.rule_id) || null,
        product_ids: productsByRule.get(offer.rule_id) || [],
        category_ids: categoriesByRule.get(offer.rule_id) || [],
      };
    });
  } catch (error: any) {
    console.error("[Order offers] target load skipped", error);
    return offers;
  }
}

function offerAppliesToItem(offer: OrderOffer, item: OfferItem) {
  if (!offer.rule_id || !offer.target_scope || offer.target_scope === "all") {
    return true;
  }

  if (offer.target_scope === "products") {
    return offer.product_ids.includes(String(item.product_id || ""));
  }

  if (offer.target_scope === "categories") {
    return offer.category_ids.includes(String(item.category_id || ""));
  }

  return true;
}

export function offerLabelForItem(
  item: OfferItem,
  offers: OrderOffer[],
  discountAmount: number,
  itemCount: number,
) {
  const matched = offers.filter((offer) => offerAppliesToItem(offer, item));

  if (matched.length) {
    return matched
      .map((offer) => {
        if (
          offer.rule_type === "buy_x_get_y" &&
          Number(offer.amount || 0) <= 0
        ) {
          return Number(item.price) === 0
            ? `${offer.rule_name} (free bags)`
            : `${offer.rule_name} (extra free bags)`;
        }
        return `${offer.rule_name} (−€${Number(offer.amount || 0).toFixed(2)})`;
      })
      .join(", ");
  }

  if (!offers.length && discountAmount > 0 && itemCount === 1) {
    return `Discount €${discountAmount.toFixed(2)}`;
  }

  return "—";
}

export async function getOrderProductIds(orderId: string): Promise<string[]> {
  if (!orderId) return [];

  const result = await pool.query(
    `SELECT product_id::text AS id
     FROM store_order_items
     WHERE order_id = $1`,
    [orderId],
  );
  return result.rows.map((row) => String(row.id));
}

export function withBundleOrderProducts(
  offers: OrderOffer[],
  orderProductIds: string[],
): OrderOffer[] {
  const onOrder = new Set(orderProductIds.map((id) => String(id)));
  return offers.map((offer) => {
    if (offer.rule_type !== "bundle") return offer;
    return {
      ...offer,
      order_product_ids: offer.product_ids.filter((id) => onOrder.has(id)),
    };
  });
}

export function withItemOfferLabels<T extends OfferItem>(
  items: T[],
  offers: OrderOffer[],
  discountAmount: number,
): Array<T & { offer_label: string }> {
  return items.map((item) => ({
    ...item,
    offer_label: offerLabelForItem(
      item,
      offers,
      discountAmount,
      items.length,
    ),
  }));
}
