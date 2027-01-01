import DiscountRulesManager from "@/components/products/DiscountRulesManager";
import { requirePlatformAdmin } from "@/lib/auth/guards";

export default async function ProductDiscountsPage() {
  await requirePlatformAdmin();

  return <DiscountRulesManager />;
}
