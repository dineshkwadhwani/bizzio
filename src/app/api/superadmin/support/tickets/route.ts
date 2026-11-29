import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-guard";
import { createAdminClient } from "@/lib/supabase/server";
import { TICKET_STATUSES, TICKET_TYPES } from "@/lib/support";

export const dynamic = "force-dynamic";

// Platform admin only: every ticket across all companies.
export async function GET(request: Request) {
  try { await requireRole("superadmin"); } catch (res) { return res as Response; }
  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const type = searchParams.get("type");

  let query = createAdminClient()
    .from("support_tickets")
    .select("id, ticket_number, ticket_type, title, description, status, status_note, created_at, updated_at, resolved_at, companies(name), creator:users!created_by(email)")
    .order("created_at", { ascending: false })
    .limit(500);
  if (status && (TICKET_STATUSES as readonly string[]).includes(status)) query = query.eq("status", status);
  if (type && (TICKET_TYPES as readonly string[]).includes(type)) query = query.eq("ticket_type", type);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Could not load tickets." }, { status: 500 });
  return NextResponse.json({ tickets: data ?? [] });
}
