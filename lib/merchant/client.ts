import jwt from "jsonwebtoken";

type ServiceAccount = {
  client_email: string;
  private_key: string;
};

function readServiceAccount(): ServiceAccount {
  const raw = process.env.GOOGLE_MERCHANT_SA_JSON || "";
  if (!raw) {
    throw new Error("GOOGLE_MERCHANT_SA_JSON is missing");
  }

  const parsed = JSON.parse(raw) as ServiceAccount;
  return {
    client_email: parsed.client_email,
    // Env values often store the key with escaped newlines
    private_key: String(parsed.private_key || "").replace(/\\n/g, "\n"),
  };
}

/** Get a Google access token from the service account. */
async function getAccessToken() {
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
    throw new Error(data.error_description || "Could not get Google access token");
  }

  return String(data.access_token);
}

function toMicros(amount: number) {
  return String(Math.round(amount * 1_000_000));
}

/**
 * Insert/update price on the supplemental API data source.
 * offerId must match the Google Sheet product id (SKU).
 */
export async function pushMerchantPrice(input: {
  accessToken: string;
  offerId: string;
  price: number;
  salePrice: number | null;
}) {
  const accountId = process.env.GOOGLE_MERCHANT_ID || "5823525392";
  const dataSourceId = process.env.GOOGLE_MERCHANT_DATA_SOURCE_ID || "";
  const language = process.env.GOOGLE_MERCHANT_LANGUAGE || "nl";
  const feedLabel = process.env.GOOGLE_MERCHANT_FEED_LABEL || "NL";

  if (!dataSourceId) {
    throw new Error("GOOGLE_MERCHANT_DATA_SOURCE_ID is missing");
  }

  const dataSource = dataSourceId.startsWith("accounts/")
    ? dataSourceId
    : `accounts/${accountId}/dataSources/${dataSourceId}`;

  const url =
    `https://merchantapi.googleapis.com/products/v1/accounts/${accountId}` +
    `/productInputs:insert?dataSource=${encodeURIComponent(dataSource)}`;

  const productAttributes: Record<string, unknown> = {
    price: {
      amountMicros: toMicros(input.price),
      currencyCode: "EUR",
    },
  };

  if (input.salePrice != null && input.salePrice < input.price) {
    productAttributes.salePrice = {
      amountMicros: toMicros(input.salePrice),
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
      offerId: input.offerId,
      contentLanguage: language,
      feedLabel,
      productAttributes,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${input.offerId}: ${res.status} ${text}`);
  }
}

export { getAccessToken };
