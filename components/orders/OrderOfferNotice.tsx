type OrderOffer = {
  rule_name?: string | null;
  rule_type?: string | null;
  amount?: number | string | null;
};

function offerTypeLabel(ruleType?: string | null) {
  if (ruleType === "quantity_tier") return "Quantity discount";
  if (ruleType === "buy_x_get_y") return "Buy X Get Y";
  if (ruleType === "n_for_price") return "Multi-buy price";
  if (ruleType === "build_your_own") return "Build your own";
  if (ruleType === "bundle") return "Bundle";
  return "Offer";
}

export default function OrderOfferNotice({
  offers,
  discountAmount,
}: {
  offers?: OrderOffer[] | null;
  discountAmount?: number | string | null;
}) {
  const savedOffers = Array.isArray(offers) ? offers : [];
  const discount = Number(discountAmount) || 0;
  const hasFreeBags = savedOffers.some(
    (offer) =>
      offer.rule_type === "buy_x_get_y" && Number(offer.amount || 0) <= 0,
  );

  if (!savedOffers.length && discount <= 0) return null;

  return (
    <div className="bg-green-50 border border-green-200 rounded-xl p-5 space-y-2">
      <h4 className="font-bold text-green-900 text-sm">Offer used on this order</h4>
      {savedOffers.length ? (
        <ul className="space-y-1.5">
          {savedOffers.map((offer, index) => (
            <li
              key={`${offer.rule_name || "offer"}-${index}`}
              className="flex flex-wrap items-baseline justify-between gap-2 text-sm text-green-900"
            >
              <span>
                {offer.rule_name || "Offer"}{" "}
                <span className="text-green-700">
                  ({offerTypeLabel(offer.rule_type)})
                </span>
              </span>
              <span className="font-semibold">
                {offer.rule_type === "buy_x_get_y" &&
                Number(offer.amount || 0) <= 0
                  ? "Extra free bags"
                  : `−€${Number(offer.amount || 0).toFixed(2)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-green-900">
          This order has a discount of €{discount.toFixed(2)}.
        </p>
      )}
      <p className="text-xs text-green-800">
        {hasFreeBags
          ? "Pack every quantity on this order, including the extra free bags. The customer paid full price for the bags they bought."
          : "Pack the full quantity on this order. The customer already paid the lower total."}
      </p>
    </div>
  );
}
