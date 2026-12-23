import { NextRequest, NextResponse } from "next/server";
import { pool } from "@/core/db";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "50");
    const offset = (page - 1) * limit;
    const q = (searchParams.get("q") || "").trim();
    const from = (searchParams.get("from") || "").trim();
    const to = (searchParams.get("to") || "").trim();

    const filters: string[] = [];
    const params: unknown[] = [];

    if (q) {
      params.push(`%${q}%`);
      const i = params.length;
      filters.push(
        `(
          action ILIKE $${i}
          OR entity ILIKE $${i}
          OR actor_label ILIKE $${i}
          OR COALESCE(entity_id, '') ILIKE $${i}
          OR COALESCE(entity_label, '') ILIKE $${i}
          OR COALESCE(geo_city, '') ILIKE $${i}
          OR COALESCE(geo_country, '') ILIKE $${i}
          OR COALESCE(geo_ip, '') ILIKE $${i}
          OR source ILIKE $${i}
        )`,
      );
    }

    if (from) {
      params.push(from);
      filters.push(`created_at::date >= $${params.length}::date`);
    }

    if (to) {
      params.push(to);
      filters.push(`created_at::date <= $${params.length}::date`);
    }

    const whereClause =
      filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";

    const baseUnion = `
      SELECT
        al.id::text,
        al.actor_id::text,
        COALESCE(u.email, (al.metadata::jsonb ->> 'email'), al.actor_id::text) AS actor_label,
        al.action,
        al.entity,
        al.entity_id::text,
        COALESCE(
          al.metadata::jsonb ->> 'name',
          al.metadata::jsonb ->> 'sku'
        ) AS entity_label,
        al.metadata::jsonb ->> 'sku' AS entity_sku,
        al.metadata::jsonb ->> 'ip' AS geo_ip,
        al.metadata::jsonb ->> 'city' AS geo_city,
        al.metadata::jsonb ->> 'country' AS geo_country,
        al.created_at,
        'general' AS source
      FROM audit_logs al
      LEFT JOIN users u ON u.id::text = al.actor_id::text

      UNION ALL

      SELECT
        ual.id::text,
        ual.actor_id::text,
        COALESCE(u.email, ual.actor_id::text) AS actor_label,
        ual.action,
        'user'            AS entity,
        ual.user_id::text AS entity_id,
        NULL              AS entity_label,
        NULL              AS entity_sku,
        NULL              AS geo_ip,
        NULL              AS geo_city,
        NULL              AS geo_country,
        ual.created_at,
        'user'            AS source
      FROM user_audit_logs ual
      LEFT JOIN users u ON u.id::text = ual.actor_id::text

      UNION ALL

      SELECT
        bal.id::text,
        bal.actor_id::text,
        COALESCE(u.email, bal.actor_id::text) AS actor_label,
        bal.action,
        'billing'          AS entity,
        bal.store_id::text AS entity_id,
        NULL               AS entity_label,
        NULL               AS entity_sku,
        NULL               AS geo_ip,
        NULL               AS geo_city,
        NULL               AS geo_country,
        bal.created_at,
        'billing'          AS source
      FROM billing_audit_logs bal
      LEFT JOIN users u ON u.id::text = bal.actor_id::text
    `;

    const listParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const result = await pool.query(
      `
      SELECT * FROM (
        ${baseUnion}
      ) AS logs
      ${whereClause}
      ORDER BY created_at DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
      `,
      listParams,
    );

    const countResult = await pool.query(
      `
      SELECT COUNT(*)::int AS total FROM (
        ${baseUnion}
      ) AS logs
      ${whereClause}
      `,
      params,
    );

    return NextResponse.json({
      logs: result.rows,
      total: countResult.rows[0]?.total || 0,
    });
  } catch (err: any) {
    console.error("activity log error:", err);
    return NextResponse.json(
      { error: err.message || "Server error" },
      { status: 500 },
    );
  }
}
