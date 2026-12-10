-- Dynamic product info sections + nutrition table for the storefront product page.
-- Safe to run more than once. Run on BOTH databases (dev and production) — they are separate.
--
-- info_sections: [{ "title": "...", "description": "...", "links": [{ "label": "...", "href": "/..." }] }]
-- nutrition:     [{ "label": "Energy", "value": "1500 kJ", "indented": false }]

ALTER TABLE store_products
  ADD COLUMN IF NOT EXISTS info_sections JSONB DEFAULT '[]'::jsonb;

ALTER TABLE store_products
  ADD COLUMN IF NOT EXISTS nutrition JSONB DEFAULT '[]'::jsonb;
