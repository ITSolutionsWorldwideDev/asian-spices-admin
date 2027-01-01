export const DISCOUNT_RULE_TYPES = [
  "quantity_tier",
  "buy_x_get_y",
  "n_for_price",
  "bundle",
  // "build_your_own", // keep for later
] as const;

export type DiscountRuleType = (typeof DISCOUNT_RULE_TYPES)[number] | "simple";

export const DISCOUNT_RULE_TYPE_LABELS: Record<DiscountRuleType, string> = {
  simple: "Simple discount",
  quantity_tier: "Quantity tiers",
  buy_x_get_y: "Buy X, get Y",
  n_for_price: "N items for a set price",
  bundle: "Bundle / buy together",
  // build_your_own: "Build your own bundle", // keep for later
};

export type DiscountAmountType = "percentage" | "fixed" | "sale_price";
export type DiscountCustomerScope = "all" | "customer_type" | "customer" | "first_order";
export type DiscountTargetScope = "all" | "products" | "categories";

export type DiscountRuleTierInput = {
  min_qty: number;
  discount_percent: number;
};

export type DiscountRuleInput = {
  name: string;
  rule_type: DiscountRuleType;
  status?: number;
  starts_at?: string | null;
  ends_at?: string | null;
  amount_type?: DiscountAmountType | null;
  amount_value?: number | null;
  customer_scope?: DiscountCustomerScope;
  customer_type?: string | null;
  customer_id?: string | null;
  coupon_code?: string | null;
  min_order_amount?: number | null;
  buy_qty?: number | null;
  get_qty?: number | null;
  get_discount_percent?: number | null;
  required_qty?: number | null;
  deal_price?: number | null;
  target_scope?: DiscountTargetScope;
  product_ids?: string[];
  category_ids?: string[];
  tiers?: DiscountRuleTierInput[];
};
