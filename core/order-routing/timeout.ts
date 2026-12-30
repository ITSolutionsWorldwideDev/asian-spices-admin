/**
 * Order auto-reroute timer.
 * Off by default. Set ORDER_TIMEOUT_ENABLED=true to turn it back on.
 */
export const isOrderTimeoutEnabled = () =>
  String(process.env.ORDER_TIMEOUT_ENABLED || "")
    .trim()
    .toLowerCase() === "true";
