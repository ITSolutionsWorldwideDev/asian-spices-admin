import {
  DISCOUNT_RULE_TYPES,
  type DiscountRuleInput,
  type DiscountRuleType,
} from "./types";

function asNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function asPositiveInt(value: unknown): number | null {
  const n = asNumber(value);
  if (n == null) return null;
  const i = Math.floor(n);
  return i > 0 ? i : null;
}

export function validateDiscountRuleInput(body: any): {
  ok: true;
  data: DiscountRuleInput;
} | {
  ok: false;
  error: string;
} {
  const name = String(body?.name || "").trim();
  const ruleType = String(body?.rule_type || "") as DiscountRuleType;

  if (!name) return { ok: false, error: "Name is required." };
  if (ruleType === "simple") {
    return {
      ok: false,
      error: "Percentage, euro, and sale price discounts stay on the product form.",
    };
  }
  if (!DISCOUNT_RULE_TYPES.includes(ruleType as (typeof DISCOUNT_RULE_TYPES)[number])) {
    return { ok: false, error: "Choose a valid discount type." };
  }

  const data: DiscountRuleInput = {
    name,
    rule_type: ruleType,
    status: Number(body?.status) === 1 ? 1 : 0,
    starts_at: body?.starts_at || null,
    ends_at: body?.ends_at || null,
    amount_type: body?.amount_type || null,
    amount_value: asNumber(body?.amount_value),
    customer_scope: body?.customer_scope || "all",
    customer_type: body?.customer_type || null,
    customer_id: body?.customer_id || null,
    coupon_code: body?.coupon_code
      ? String(body.coupon_code).trim().toUpperCase()
      : null,
    min_order_amount: asNumber(body?.min_order_amount) ?? 0,
    buy_qty: asPositiveInt(body?.buy_qty),
    get_qty: asPositiveInt(body?.get_qty),
    get_discount_percent: asNumber(body?.get_discount_percent),
    required_qty: asPositiveInt(body?.required_qty),
    deal_price: asNumber(body?.deal_price),
    target_scope: body?.target_scope || "all",
    product_ids: Array.isArray(body?.product_ids)
      ? body.product_ids.map(String).filter(Boolean)
      : [],
    category_ids: Array.isArray(body?.category_ids)
      ? body.category_ids.map(String).filter(Boolean)
      : [],
    tiers: Array.isArray(body?.tiers)
      ? body.tiers
          .map((tier: any) => ({
            min_qty: asPositiveInt(tier?.min_qty) || 0,
            discount_percent: asNumber(tier?.discount_percent) || 0,
          }))
          .filter((tier: { min_qty: number; discount_percent: number }) => tier.min_qty > 0)
      : [],
  };

  if (
    data.customer_scope !== "all" &&
    data.customer_scope !== "customer_type" &&
    data.customer_scope !== "customer" &&
    data.customer_scope !== "first_order"
  ) {
    return { ok: false, error: "Choose a valid customer rule." };
  }

  if (data.customer_scope === "customer_type" && !data.customer_type) {
    return { ok: false, error: "Choose B2C or B2B for this customer group." };
  }

  if (data.customer_scope === "customer" && !data.customer_id) {
    return { ok: false, error: "Choose the customer who should get this discount." };
  }

  if (data.target_scope === "products" && !(data.product_ids || []).length) {
    return { ok: false, error: "Select at least one product." };
  }

  if (data.target_scope === "categories" && !(data.category_ids || []).length) {
    return { ok: false, error: "Select at least one category." };
  }

  if (ruleType === "quantity_tier") {
    if (!(data.tiers || []).length) {
      return { ok: false, error: "Add at least one quantity tier." };
    }
    for (const tier of data.tiers || []) {
      if (tier.discount_percent <= 0 || tier.discount_percent > 100) {
        return { ok: false, error: "Each tier needs a percent between 1 and 100." };
      }
    }
  }

  if (ruleType === "buy_x_get_y") {
    if (!data.buy_qty || !data.get_qty) {
      return { ok: false, error: "Enter buy quantity and get quantity." };
    }
    const percent = data.get_discount_percent ?? 100;
    if (percent <= 0 || percent > 100) {
      return { ok: false, error: "Get-item discount must be between 1 and 100." };
    }
    data.get_discount_percent = percent;
  }

  // if (ruleType === "n_for_price" || ruleType === "build_your_own") {
  if (ruleType === "n_for_price") {
    if (!data.required_qty || data.required_qty < 2) {
      return { ok: false, error: "Enter how many items are needed for the deal." };
    }
    if (data.deal_price == null || data.deal_price < 0) {
      return { ok: false, error: "Enter the deal price." };
    }
    if (data.target_scope === "all") {
      return { ok: false, error: "Choose the products or categories in this deal." };
    }
  }

  if (ruleType === "bundle") {
    if ((data.product_ids || []).length < 2) {
      return { ok: false, error: "A bundle needs at least two products." };
    }
    data.target_scope = "products";
    if (
      (data.deal_price == null || data.deal_price < 0) &&
      (data.amount_value == null || data.amount_value <= 0)
    ) {
      return { ok: false, error: "Enter a bundle price or a bundle discount." };
    }
  }

  return { ok: true, data };
}
