import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-guard";

export const dynamic = "force-dynamic";

// Row-level security limits this to the submitter's own ticket, or any ticket for the platform admin.
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  let guard;
  try { guard = await requireRole("superadmin", "company_admin", "employee"); } catch (res) { return res as Response; }
  if (!z.string().uuid().safeParse(params.id).success) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

  const { data, error } = await guard.supabase
    .from("support_tickets")
    .select("id, ticket_number, ticket_type, title, description, status, status_note, created_at, updated_at, resolved_at, support_ticket_history(id, from_status, to_status, note, created_at)")
    .eq("id", params.id)
    .order("created_at", { referencedTable: "support_ticket_history", ascending: true })
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not load the ticket." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  return NextResponse.json({ ticket: data });
}
