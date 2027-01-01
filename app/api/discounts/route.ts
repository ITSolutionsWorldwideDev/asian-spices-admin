import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";
import { ensureDiscountRulesSchema } from "@/lib/discounts/schema";
import { validateDiscountRuleInput } from "@/lib/discounts/validate";
import { loadDiscountRule, saveDiscountRule } from "@/lib/discounts/save";

export async function GET(req: NextRequest) {
  await requirePlatformAdmin();
  await ensureDiscountRulesSchema();

  const search = new URL(req.url).searchParams.get("search")?.trim();
  const values: string[] = [];
  let where = "";

  if (search) {
    values.push(`%${search}%`);
    where = `WHERE (name ILIKE $1 OR rule_type ILIKE $1)
      AND rule_type <> 'build_your_own'`;
  } else {
    // Hide Build your own bundle for now; keep the saved rules for later.
    where = `WHERE rule_type <> 'build_your_own'`;
  }

  const result = await pool.query(
    `
    SELECT *
    FROM discount_rules
    ${where}
    ORDER BY created_at DESC
    `,
    values,
  );

  return NextResponse.json({ items: result.rows });
}

export async function POST(req: NextRequest) {
  await requirePlatformAdmin();
  await ensureDiscountRulesSchema();

  try {
    const body = await req.json();
    const parsed = validateDiscountRuleInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const id = await saveDiscountRule(parsed.data);
    const item = await loadDiscountRule(id);
    return NextResponse.json({ success: true, item });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Could not save discount rule." },
      { status: 500 },
    );
  }
}
