import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-guard";
import { createAdminClient } from "@/lib/supabase/server";
import { allowedApprovalTypes } from "@/lib/plans";
import { companyPlanBundle } from "@/lib/plan-sync";

export const dynamic = "force-dynamic";

/** The kinds of approval this company's plan lets people see and decide. */
export async function GET() {
  let guard;
  try {
    guard = await requireRole("employee", "company_admin");
  } catch (res) {
    return res as Response;
  }
  const plan = await companyPlanBundle(createAdminClient(), guard.profile.company_id);
  return NextResponse.json({ allowed: allowedApprovalTypes(plan) });
}
