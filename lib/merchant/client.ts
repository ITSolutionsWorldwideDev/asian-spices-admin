import jwt from "jsonwebtoken";

type ServiceAccount = {
  client_email: string;
  private_key: string;
};

export type MerchantProductInput = {
  /** Merchant Center Product-ID. This is the shop product UUID. */
  offerId: string;
  /** Shop SKU, stored separately from Product-ID */
  sku: string;
  title: string;
  description: string;
  link: string;
  imageLink: string;
  availability: "IN_STOCK" | "OUT_OF_STOCK";
  price: number;
  salePrice: number | null;
  brand?: string | null;
};

function readServiceAccount(): ServiceAccount {
  const raw = process.env.GOOGLE_MERCHANT_SA_JSON || "";
  if (!raw) {
    throw new Error("GOOGLE_MERCHANT_SA_JSON is missing");
  }

  let parsed: ServiceAccount;
  try {
    parsed = JSON.parse(raw) as ServiceAccount;
  } catch {
    throw new Error("GOOGLE_MERCHANT_SA_JSON is not valid JSON");
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error(
      "GOOGLE_MERCHANT_SA_JSON is missing client_email or private_key",
    );
  }

  return {
    client_email: parsed.client_email,
    // Env values often store the key with escaped newlines
    private_key: String(parsed.private_key || "").replace(/\\n/g, "\n"),
  };
}

export function hasMerchantConfig() {
  return Boolean(
    process.env.GOOGLE_MERCHANT_SA_JSON &&
      process.env.GOOGLE_MERCHANT_DATA_SOURCE_ID,
  );
}

export function getMissingMerchantConfig() {
  const missing: string[] = [];
  if (!process.env.GOOGLE_MERCHANT_SA_JSON) {
    missing.push("GOOGLE_MERCHANT_SA_JSON");
  }
  if (!process.env.GOOGLE_MERCHANT_DATA_SOURCE_ID) {
    missing.push("GOOGLE_MERCHANT_DATA_SOURCE_ID");
  }
  return missing;
}

function getMerchantAccountId() {
  return process.env.GOOGLE_MERCHANT_ID || "5823525392";
}

function getMerchantDataSource() {
  const accountId = getMerchantAccountId();
  const dataSourceId = process.env.GOOGLE_MERCHANT_DATA_SOURCE_ID || "";
  if (!dataSourceId) {
    throw new Error("GOOGLE_MERCHANT_DATA_SOURCE_ID is missing");
  }

  return dataSourceId.startsWith("accounts/")
    ? dataSourceId
    : `accounts/${accountId}/dataSources/${dataSourceId}`;
}

function getMerchantLanguage() {
  return process.env.GOOGLE_MERCHANT_LANGUAGE || "nl";
}

function getMerchantFeedLabel() {
  return process.env.GOOGLE_MERCHANT_FEED_LABEL || "NL";
}

/** Get a Google access token from the service account. */
export async function getAccessToken() {
  const account = readServiceAccount();
  const now = Math.floor(Date.now() / 1000);

  const assertion = jwt.sign(
    {
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/content",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    },
    account.private_key,
    { algorithm: "RS256" },
  );

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(
      data.error_description ||
        data.error ||
        `Could not get Google access token (${res.status})`,
    );
  }

  return String(data.access_token);
}

function toMicros(amount: number) {
  return String(Math.round(amount * 1_000_000));
}

/**
 * Create or update one product in Merchant Center.
 * offerId is the shop product UUID. SKU is sent as its own attribute.
 */
export async function pushMerchantProduct(input: {
  accessToken: string;
  product: MerchantProductInput;
}) {
  const accountId = getMerchantAccountId();
  const dataSource = getMerchantDataSource();
  const url =
    `https://merchantapi.googleapis.com/products/v1/accounts/${accountId}` +
    `/productInputs:insert?dataSource=${encodeURIComponent(dataSource)}`;

  const productAttributes: Record<string, unknown> = {
    title: input.product.title,
    description: input.product.description,
    link: input.product.link,
    imageLink: input.product.imageLink,
    availability: input.product.availability,
    condition: "NEW",
    price: {
      amountMicros: toMicros(input.product.price),
      currencyCode: "EUR",
    },
  };

  if (input.product.brand) {
    productAttributes.brand = input.product.brand;
  }

  // Google has no sku field. MPN is the standard place for the shop SKU.
  if (input.product.sku) {
    productAttributes.mpn = input.product.sku;
  }

  if (
    input.product.salePrice != null &&
    input.product.salePrice < input.product.price
  ) {
    productAttributes.salePrice = {
      amountMicros: toMicros(input.product.salePrice),
      currencyCode: "EUR",
    };
  }

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      offerId: input.product.offerId,
      contentLanguage: getMerchantLanguage(),
      feedLabel: getMerchantFeedLabel(),
      productAttributes,
      customAttributes: input.product.sku
        ? [{ name: "sku", value: input.product.sku }]
        : [],
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${input.product.offerId}: ${res.status} ${text}`);
  }
}

/** Remove one product from the configured Merchant data source. */
export async function deleteMerchantProduct(input: {
  accessToken: string;
  offerId: string;
}) {
  const accountId = getMerchantAccountId();
  const dataSource = getMerchantDataSource();
  const productInput = `${getMerchantLanguage()}~${getMerchantFeedLabel()}~${input.offerId}`;
  const url =
    `https://merchantapi.googleapis.com/products/v1/accounts/${accountId}` +
    `/productInputs/${productInput}?dataSource=${encodeURIComponent(dataSource)}`;

  const res = await fetch(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${input.accessToken}` },
  });

  // Already gone is fine
  if (res.status === 404) return;

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${input.offerId}: ${res.status} ${text}`);
  }
}
