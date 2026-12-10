// app/api/products/export/route.ts

import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requirePlatformAdmin } from "@/lib/auth/guards";
import { pool } from "@/core/db";
import {
  infoFieldHeaders,
  resolveInfoSections,
} from "@/lib/products/productContent";
import {
  MAX_INFO_SECTIONS,
  parseNutrition,
} from "@/lib/validations/productContent";

type ExportRow = {
  name: string;
  slug: string | null;
  sku: string | null;
  item_code: string | null;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  country_of_origin: string | null;
  description: string | null;
  health_benefits: string | null;
  base_price: number | null;
  weight: string | null;
  quantity: number | null;
  discount_type: string | null;
  discount_value: number | null;
  status: number | null;
  images: string | null;
  b2b_prices: unknown;
  info_sections: unknown;
  nutrition: unknown;
  field1_label: string | null;
  field1_value: string | null;
  field2_label: string | null;
  field2_value: string | null;
  field3_label: string | null;
  field3_value: string | null;
  field4_label: string | null;
  field4_value: string | null;
  field5_label: string | null;
  field5_value: string | null;
};

export async function GET() {
  await requirePlatformAdmin();

  const { rows } = await pool.query<ExportRow>(`
    SELECT
      p.name,
      p.slug,
      p.sku,
      p.item_code,
      c.name AS category,
      sc.name AS subcategory,
      b.name AS brand,
      COALESCE(co.country_name, p.country_of_origin) AS country_of_origin,
      p.description,
      p.health_benefits,
      p.base_price,
      p.weight,
      p.quantity,
      p.discount_type,
      p.discount_value,
      p.status,
      p.field1_label, p.field1_value,
      p.field2_label, p.field2_value,
      p.field3_label, p.field3_value,
      p.field4_label, p.field4_value,
      p.field5_label, p.field5_value,
      -- to_jsonb(p) -> 'col' gives NULL (not an error) if the column is not migrated yet
      to_jsonb(p) -> 'info_sections' AS info_sections,
      to_jsonb(p) -> 'nutrition' AS nutrition,
      (
        SELECT string_agg(spi.url, ',' ORDER BY spi.sort_order ASC NULLS LAST, spi.id ASC)
        FROM store_product_images spi
        WHERE spi.product_id = p.id
      ) AS images,
      (
        SELECT COALESCE(
          json_agg(
            json_build_object(
              'min_quantity', spp.min_quantity,
              'price', spp.price
            )
            ORDER BY spp.min_quantity ASC
          ),
          '[]'::json
        )
        FROM store_product_prices spp
        WHERE spp.product_id = p.id
          AND spp.customer_type = 'B2B'
      ) AS b2b_prices
    FROM store_products p
    LEFT JOIN store_categories c ON c.id = p.category_id
    LEFT JOIN store_subcategories sc ON sc.id = p.subcategory_id
    LEFT JOIN store_brands b ON b.brand_id = p.brand_id
    LEFT JOIN countries co ON co.country_id = p.country_id
    ORDER BY p.name ASC
  `);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Products");

  const infoHeaders: string[] = [];
  for (let i = 1; i <= MAX_INFO_SECTIONS; i++) {
    const { label, value } = infoFieldHeaders(i);
    infoHeaders.push(label, value);
  }

  const headers = [
    "Name",
    "Slug",
    "SKU",
    "Item Code",
    "Category",
    "Subcategory",
    "Brand",
    "Country of Origin",
    "Description",
    "Health Benefits",
    "Base Price",
    "Weight",
    "Quantity",
    "Discount Type",
    "Discount Value",
    "Status",
    "Images",
    "B2B Prices",
    ...infoHeaders,
    "Nutrition",
  ];

  sheet.columns = headers.map((header) => ({
    header,
    width:
      header === "Description" || header === "Health Benefits" || header === "Images"
        ? 40
        : 22,
  }));

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.getRow(1).font = { bold: true };
  sheet.getRow(1).eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEFEFEF" },
    };
  });

  for (const row of rows) {
    const b2b =
      Array.isArray(row.b2b_prices) && row.b2b_prices.length > 0
        ? JSON.stringify(row.b2b_prices)
        : "";
    const infoSections = resolveInfoSections(row.info_sections, row);
    const nutrition = parseNutrition(row.nutrition).items;

    // Always export as 5 plain label/value pairs (not one JSON cell)
    const infoCells: string[] = [];
    for (let i = 0; i < MAX_INFO_SECTIONS; i++) {
      const section = infoSections[i];
      infoCells.push(section?.title ?? "", section?.description ?? "");
    }

    sheet.addRow([
      row.name ?? "",
      row.slug ?? "",
      row.sku ?? "",
      row.item_code ?? "",
      row.category ?? "",
      row.subcategory ?? "",
      row.brand ?? "",
      row.country_of_origin ?? "",
      row.description ?? "",
      row.health_benefits ?? "",
      row.base_price ?? "",
      row.weight ?? "",
      row.quantity ?? "",
      row.discount_type ?? "",
      row.discount_value ?? "",
      row.status ? "Active" : "Inactive",
      row.images ?? "",
      b2b,
      ...infoCells,
      nutrition.length > 0 ? JSON.stringify(nutrition) : "",
    ]);
  }

  const buffer = await workbook.xlsx.writeBuffer();
  const date = new Date().toISOString().slice(0, 10);

  return new NextResponse(buffer, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="products-export-${date}.xlsx"`,
    },
  });
}
