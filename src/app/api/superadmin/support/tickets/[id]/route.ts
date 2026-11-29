import { NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/lib/auth-guard";
import { STATUS_TRANSITIONS, TICKET_STATUSES, type TicketStatus } from "@/lib/support";

export const dynamic = "force-dynamic";

const UpdateStatusSchema = z.object({
  status: z.enum(TICKET_STATUSES),
  note: z.string().trim().max(2000).optional(),
});

// Platform admin only. The user-scoped client is used on purpose so the database
// records who made the change and applies the superadmin-only update policy.
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  let guard;
  try { guard = await requireRole("superadmin"); } catch (res) { return res as Response; }
  if (!z.string().uuid().safeParse(params.id).success) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });

  const parsed = UpdateStatusSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a valid status." }, { status: 400 });
  const { status, note } = parsed.data;

  const { data: current } = await guard.supabase.from("support_tickets").select("id, status").eq("id", params.id).maybeSingle();
  if (!current) return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
  if (!STATUS_TRANSITIONS[current.status as TicketStatus]?.includes(status)) {
    return NextResponse.json({ error: `A ticket cannot move from ${current.status} to ${status}.` }, { status: 400 });
  }
  if (status === "wont_fix" && !note) {
    return NextResponse.json({ error: "Add a note explaining why this will not be fixed." }, { status: 400 });
  }

  const { data, error } = await guard.supabase
    .from("support_tickets")
    .update({ status, status_note: note || null })
    .eq("id", params.id)
    .eq("status", current.status)
    .select("id, ticket_number, ticket_type, title, description, status, status_note, created_at, updated_at, resolved_at")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not update the ticket." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "The ticket changed while you were editing it. Refresh and try again." }, { status: 409 });
  return NextResponse.json({ ticket: data });
}
