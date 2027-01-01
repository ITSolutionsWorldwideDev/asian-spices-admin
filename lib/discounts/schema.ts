import { pool } from "@/core/db";

let ensured = false;

export async function ensureDiscountRulesSchema() {
  if (ensured) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS discount_rules (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar(200) NOT NULL,
      rule_type varchar(40) NOT NULL,
      status smallint NOT NULL DEFAULT 0,
      starts_at timestamptz,
      ends_at timestamptz,
      amount_type varchar(20),
      amount_value numeric,
      customer_scope varchar(30) NOT NULL DEFAULT 'all',
      customer_type varchar(20),
      customer_id uuid,
      coupon_code varchar(80),
      min_order_amount numeric NOT NULL DEFAULT 0,
      buy_qty integer,
      get_qty integer,
      get_discount_percent numeric,
      required_qty integer,
      deal_price numeric,
      target_scope varchar(20) NOT NULL DEFAULT 'all',
      created_at timestamptz NOT NULL DEFAULT NOW(),
      updated_at timestamptz NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS discount_rule_targets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      rule_id uuid NOT NULL REFERENCES discount_rules(id) ON DELETE CASCADE,
      product_id uuid,
      category_id uuid
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS discount_rule_tiers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      rule_id uuid NOT NULL REFERENCES discount_rules(id) ON DELETE CASCADE,
      min_qty integer NOT NULL,
      discount_percent numeric NOT NULL
    )
  `);

  await pool.query(
    `CREATE INDEX IF NOT EXISTS discount_rules_status_idx ON discount_rules (status)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS discount_rule_targets_rule_idx ON discount_rule_targets (rule_id)`,
  );
  await pool.query(
    `CREATE INDEX IF NOT EXISTS discount_rule_tiers_rule_idx ON discount_rule_tiers (rule_id)`,
  );

  ensured = true;
}
