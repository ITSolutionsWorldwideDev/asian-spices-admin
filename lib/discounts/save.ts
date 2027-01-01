import { pool } from "@/core/db";
import type { DiscountRuleInput } from "./types";

export async function loadDiscountRule(id: string) {
  const ruleRes = await pool.query(`SELECT * FROM discount_rules WHERE id = $1`, [id]);
  const rule = ruleRes.rows[0];
  if (!rule) return null;

  const [targets, tiers] = await Promise.all([
    pool.query(
      `SELECT product_id::text AS product_id, category_id::text AS category_id
       FROM discount_rule_targets WHERE rule_id = $1`,
      [id],
    ),
    pool.query(
      `SELECT min_qty, discount_percent
       FROM discount_rule_tiers WHERE rule_id = $1
       ORDER BY min_qty ASC`,
      [id],
    ),
  ]);

  return {
    ...rule,
    product_ids: targets.rows.map((r) => r.product_id).filter(Boolean),
    category_ids: targets.rows.map((r) => r.category_id).filter(Boolean),
    tiers: tiers.rows,
  };
}

export async function saveDiscountRule(data: DiscountRuleInput, id?: string) {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const values = [
      data.name,
      data.rule_type,
      data.status ?? 0,
      data.starts_at || null,
      data.ends_at || null,
      data.amount_type || null,
      data.amount_value ?? null,
      data.customer_scope || "all",
      data.customer_type || null,
      data.customer_id || null,
      data.coupon_code || null,
      data.min_order_amount ?? 0,
      data.buy_qty ?? null,
      data.get_qty ?? null,
      data.get_discount_percent ?? null,
      data.required_qty ?? null,
      data.deal_price ?? null,
      data.target_scope || "all",
    ];

    let ruleId = id;

    if (id) {
      const updated = await client.query(
        `
        UPDATE discount_rules SET
          name = $1,
          rule_type = $2,
          status = $3,
          starts_at = $4,
          ends_at = $5,
          amount_type = $6,
          amount_value = $7,
          customer_scope = $8,
          customer_type = $9,
          customer_id = $10,
          coupon_code = $11,
          min_order_amount = $12,
          buy_qty = $13,
          get_qty = $14,
          get_discount_percent = $15,
          required_qty = $16,
          deal_price = $17,
          target_scope = $18,
          updated_at = NOW()
        WHERE id = $19
        RETURNING id
        `,
        [...values, id],
      );
      if (!updated.rowCount) {
        throw new Error("Discount rule not found.");
      }
    } else {
      const inserted = await client.query(
        `
        INSERT INTO discount_rules (
          name, rule_type, status, starts_at, ends_at, amount_type, amount_value,
          customer_scope, customer_type, customer_id, coupon_code, min_order_amount,
          buy_qty, get_qty, get_discount_percent, required_qty, deal_price, target_scope
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
        RETURNING id
        `,
        values,
      );
      ruleId = inserted.rows[0].id;
    }

    await client.query(`DELETE FROM discount_rule_targets WHERE rule_id = $1`, [ruleId]);
    await client.query(`DELETE FROM discount_rule_tiers WHERE rule_id = $1`, [ruleId]);

    for (const productId of data.product_ids || []) {
      await client.query(
        `INSERT INTO discount_rule_targets (rule_id, product_id) VALUES ($1, $2)`,
        [ruleId, productId],
      );
    }

    for (const categoryId of data.category_ids || []) {
      await client.query(
        `INSERT INTO discount_rule_targets (rule_id, category_id) VALUES ($1, $2)`,
        [ruleId, categoryId],
      );
    }

    for (const tier of data.tiers || []) {
      await client.query(
        `INSERT INTO discount_rule_tiers (rule_id, min_qty, discount_percent)
         VALUES ($1, $2, $3)`,
        [ruleId, tier.min_qty, tier.discount_percent],
      );
    }

    await client.query("COMMIT");
    return ruleId as string;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
