import { NextRequest, NextResponse } from "next/server";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";
import { ensureDiscountRulesSchema } from "@/lib/discounts/schema";
import { validateDiscountRuleInput } from "@/lib/discounts/validate";
import { loadDiscountRule, saveDiscountRule } from "@/lib/discounts/save";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requirePlatformAdmin();
  await ensureDiscountRulesSchema();

  const { id } = await params;
  const item = await loadDiscountRule(id);
  if (!item) {
    return NextResponse.json({ error: "Discount rule not found." }, { status: 404 });
  }
  return NextResponse.json({ item });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requirePlatformAdmin();
  await ensureDiscountRulesSchema();

  try {
    const { id } = await params;
    const body = await req.json();
    const parsed = validateDiscountRuleInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    await saveDiscountRule(parsed.data, id);
    const item = await loadDiscountRule(id);
    return NextResponse.json({ success: true, item });
  } catch (error: any) {
    const status = error.message === "Discount rule not found." ? 404 : 500;
    return NextResponse.json(
      { error: error.message || "Could not update discount rule." },
      { status },
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  await requirePlatformAdmin();
  await ensureDiscountRulesSchema();

  const { id } = await params;
  const result = await pool.query(
    `DELETE FROM discount_rules WHERE id = $1 RETURNING id`,
    [id],
  );

  if (!result.rowCount) {
    return NextResponse.json({ error: "Discount rule not found." }, { status: 404 });
  }

  return NextResponse.json({ success: true });
}
