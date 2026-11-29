import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-guard";
import { TICKET_TYPES } from "@/lib/support";

export const dynamic = "force-dynamic";

const CreateTicketSchema = z.object({
  ticket_type: z.enum(TICKET_TYPES),
  title: z.string().trim().min(3, "Enter a title of at least 3 characters.").max(200),
  description: z.string().trim().min(5, "Describe the issue in at least 5 characters.").max(5000),
});

const TICKET_FIELDS = "id, ticket_number, ticket_type, title, description, status, status_note, created_at, updated_at, resolved_at";

// Support is open to every signed-in role and is not tied to a plan.
export async function GET() {
  let guard;
  try { guard = await requireRole("superadmin", "company_admin", "employee"); } catch (res) { return res as Response; }
  const { data, error } = await guard.supabase
    .from("support_tickets")
    .select(TICKET_FIELDS)
    .eq("created_by", guard.user.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: "Could not load your tickets." }, { status: 500 });
  return NextResponse.json({ tickets: data ?? [] });
}

export async function POST(request: Request) {
  let guard;
  try { guard = await requireRole("superadmin", "company_admin", "employee"); } catch (res) { return res as Response; }

  const parsed = CreateTicketSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Enter a valid ticket.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  const { data, error } = await guard.supabase
    .from("support_tickets")
    .insert({
      ...parsed.data,
      created_by: guard.user.id,
      company_id: guard.profile.company_id ?? null,
    })
    .select(TICKET_FIELDS)
    .single();
  if (error) return NextResponse.json({ error: "Could not create the ticket." }, { status: 500 });
  return NextResponse.json({ ticket: data }, { status: 201 });
}
