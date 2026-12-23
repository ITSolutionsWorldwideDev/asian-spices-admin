import { NextResponse } from "next/server";
import { syncMerchantPrices } from "@/lib/merchant/sync";

function isAuthorized(req: Request) {
  const secret = process.env.MERCHANT_SYNC_SECRET || process.env.CRON_SECRET;
  if (!secret) return false;

  const header = req.headers.get("authorization") || "";
  return header === `Bearer ${secret}`;
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncMerchantPrices();
    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    console.error("Merchant price sync failed:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "Sync failed" },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  return GET(req);
}
