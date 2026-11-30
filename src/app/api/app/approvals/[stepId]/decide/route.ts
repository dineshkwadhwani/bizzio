import { NextResponse } from "next/server";
import { requireRole } from "@/lib/auth-guard";
import { createAdminClient } from "@/lib/supabase/server";
import { notifyEmployeeById } from "@/lib/notifications";
import { effectiveToggles } from "@/lib/permissions";
import { approvalPlanError } from "@/lib/plans";
import { companyPlanBundle } from "@/lib/plan-sync";

/**
 * Shared Approval Engine decision endpoint (main spec §7, Database-Schema §3).
 * Fully wired for `leave_request`. Timesheet and Expense approval follow the
 * exact same pattern (see Module 4 §1.4 and Module 5 §2) — extend the switch
 * below when building those out.
 */
export async function POST(
  request: Request,
  { params }: { params: { stepId: string } }
) {
  let guard;
  try {
    guard = await requireRole("employee", "company_admin");
  } catch (res) {
    return res as Response;
  }

  const { decision, comment } = await request.json();
  if (!["approved", "rejected", "returned"].includes(decision)) {
    return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  }
  if (["rejected", "returned"].includes(decision) && !comment?.trim()) {
    return NextResponse.json({ error: "A comment is required for rejection or return." }, { status: 400 });
  }

  // Authorization is checked explicitly below against the authenticated
  // employee, while the decision itself uses the server client so RLS cannot
  // hide a valid approval step created for that employee.
  const database = createAdminClient();
  const { data: approver } = guard.profile.role === "employee"
    ? await database.from("employees").select("id, company_id, status, left_at, hierarchy_role, permission_overrides, permission_templates(toggles)").eq("user_id", guard.user.id).single()
    : { data: { id: null, company_id: guard.profile.company_id } };
  if (!approver) return NextResponse.json({ error: "Approver record not found" }, { status: 404 });

  const { data: step } = await database.from("approval_steps").select("*").eq("id", params.stepId).single();
  const approverTemplate = Array.isArray((approver as any).permission_templates) ? (approver as any).permission_templates[0] : (approver as any).permission_templates;
  const approverToggles = effectiveToggles(approverTemplate?.toggles, (approver as any).permission_overrides);
  const requiredApprovalPermission = step?.entity_type === "leave_request" ? "approve_leave" : step?.entity_type === "expense_claim" ? "approve_expenses" : null;
  const hasRequiredApprovalPermission = guard.profile.role === "company_admin" || !requiredApprovalPermission || approverToggles[requiredApprovalPermission] === true;
  const isAuthorized = step && step.company_id === approver.company_id && step.status === "pending" && hasRequiredApprovalPermission &&
    (guard.profile.role === "company_admin" || (approver.status === "active" && !approver.left_at && ["manager", "director", "ceo"].includes(approver.hierarchy_role ?? ""))) && (
    step.approver_employee_id === approver.id ||
    step.approver_user_id === guard.user.id
  );
  if (!isAuthorized) {
    return NextResponse.json({ error: "This approval step is not actionable by you." }, { status: 403 });
  }

  // The company's plan must still include the module this approval belongs to
  // (and the approval feature itself), whoever is deciding, company admins included.
  const plan = await companyPlanBundle(database, step.company_id);
  const planError = approvalPlanError(step.entity_type, plan, requiredApprovalPermission);
  if (planError) return NextResponse.json({ error: planError.message }, { status: planError.status });

  if (decision === "returned" && step.entity_type !== "expense_claim") {
    return NextResponse.json({ error: "Only expense claims can be returned to the employee." }, { status: 400 });
  }

  if (decision === "approved" && step.entity_type === "leave_request") {
    const balanceError = await earnedLeaveBalanceError(database, step.entity_id, approver.company_id);
    if (balanceError) return NextResponse.json({ error: balanceError }, { status: 400 });
  }

  await database
    .from("approval_steps")
    .update({ status: decision === "returned" ? "rejected" : decision, comment, decided_at: new Date().toISOString() })
    .eq("id", step.id);

  if (step.entity_type === "leave_request") {
    await handleLeaveDecision(database, step, decision, approver.company_id);
  } else if (step.entity_type === "timesheet") {
    await handleTimesheetDecision(database, step, decision, approver.company_id);
  } else if (step.entity_type === "expense_claim") {
    await handleExpenseDecision(database, step, decision, approver.company_id);
  }

  return NextResponse.json({ ok: true });
}

async function earnedLeaveBalanceError(supabase: any, requestId: string, companyId: string) {
  const { data: request } = await supabase.from("leave_requests").select("id, employee_id, leave_type_id, start_date, end_date, is_half_day, leave_types(name)").eq("id", requestId).eq("company_id", companyId).single();
  if (!request) return "Leave request not found.";
  const type = Array.isArray(request.leave_types) ? request.leave_types[0] : request.leave_types;
  if (!/earned\s*leave/.test((type?.name ?? "").toLowerCase())) return null;
  const { data: balance } = await supabase.from("leave_balances").select("balance").eq("employee_id", request.employee_id).eq("leave_type_id", request.leave_type_id).maybeSingle();
  if (!balance) return "No earned leave balance is configured for this employee.";
  const requestDays = (Math.floor((new Date(`${request.end_date}T00:00:00Z`).getTime() - new Date(`${request.start_date}T00:00:00Z`).getTime()) / 86400000) + 1) * (request.is_half_day ? 0.5 : 1);
  const { data: pending } = await supabase.from("leave_requests").select("start_date, end_date, is_half_day").eq("employee_id", request.employee_id).eq("leave_type_id", request.leave_type_id).in("status", ["submitted", "pending_level2"]).neq("id", request.id);
  const reserved = (pending ?? []).reduce((total: number, item: any) => total + (Math.floor((new Date(`${item.end_date}T00:00:00Z`).getTime() - new Date(`${item.start_date}T00:00:00Z`).getTime()) / 86400000) + 1) * (item.is_half_day ? 0.5 : 1), 0);
  return requestDays > Number(balance.balance) - reserved ? `Insufficient earned leave balance. Available balance: ${Math.max(0, Number(balance.balance) - reserved)} days.` : null;
}

async function handleTimesheetDecision(supabase: any, step: any, decision: string, companyId: string) {
  const { data: timesheet } = await supabase.from("timesheets").select("*, employee:employees(*, users!employees_user_id_fkey(email, id))").eq("id", step.entity_id).single();
  if (!timesheet) return;

  if (decision === "rejected") {
    await supabase.from("timesheets").update({ status: "rejected" }).eq("id", timesheet.id);
    if (timesheet.employee?.user_id) {
      await notifyEmployeeById(timesheet.employee_id, {
        type: "timesheet_approval",
        title: "Timesheet rejected",
        body: "Your timesheet was rejected by your manager.",
        entityType: "timesheet",
        entityId: timesheet.id
      });
    }
    return;
  }

  await supabase.from("timesheets").update({ status: "approved" }).eq("id", timesheet.id);
  if (timesheet.employee?.user_id) {
    await notifyEmployeeById(timesheet.employee_id, {
      type: "timesheet_approval",
      title: "Timesheet approved",
      body: "Your timesheet was approved.",
      entityType: "timesheet",
      entityId: timesheet.id
    });
  }
}

async function handleExpenseDecision(supabase: any, step: any, decision: string, companyId: string) {
  const { data: claim } = await supabase.from("expense_claims").select("*, employee:employees(*, users!employees_user_id_fkey(id, email))").eq("id", step.entity_id).eq("company_id", companyId).single();
  if (!claim) return;

  if (decision === "returned") {
      await supabase.from("expense_claims").update({ status: "draft", submitted_at: null }).eq("id", claim.id).eq("company_id", companyId);
    if (claim.employee?.user_id) {
      await notifyEmployeeById(claim.employee_id, {
        type: "expense_claim_decision",
        title: "Expense claim returned for changes",
        body: "Your expense claim was returned for changes. Please review the approver comment and resubmit it.",
        entityType: "expense_claim",
        entityId: claim.id
      });
    }
    return;
  }

  if (decision === "rejected") {
    await supabase.from("expense_claims").update({ status: "rejected" }).eq("id", claim.id).eq("company_id", companyId);
    if (claim.employee?.user_id) {
      await notifyEmployeeById(claim.employee_id, {
        type: "expense_claim_decision",
        title: "Expense claim rejected",
        body: "Your expense claim was rejected.",
        entityType: "expense_claim",
        entityId: claim.id
      });
    }
    return;
  }

  const { data: company } = await supabase.from("companies").select("approval_hierarchy_depth").eq("id", companyId).single();
  if (step.level === 1 && company?.approval_hierarchy_depth === 2) {
    const { data: approver } = await supabase.from("employees").select("reporting_manager_id").eq("id", step.approver_employee_id).single();
    if (approver?.reporting_manager_id) {
      await supabase.from("expense_claims").update({ status: "pending_level2" }).eq("id", claim.id).eq("company_id", companyId);
      await supabase.from("approval_steps").insert({
        entity_type: "expense_claim",
        entity_id: claim.id,
        company_id: companyId,
        level: 2,
        approver_employee_id: approver.reporting_manager_id,
        status: "pending"
      });
      return;
    }
  }

  await supabase.from("expense_claims").update({ status: "ready_for_payment" }).eq("id", claim.id).eq("company_id", companyId);
  if (claim.employee?.user_id) {
    await notifyEmployeeById(claim.employee_id, {
      type: "expense_claim_decision",
      title: "Expense claim approved",
      body: "Your expense claim was approved.",
      entityType: "expense_claim",
      entityId: claim.id
    });
  }
}

async function handleLeaveDecision(supabase: any, step: any, decision: string, companyId: string) {
  const { data: leaveRequest } = await supabase.from("leave_requests").select("*").eq("id", step.entity_id).eq("company_id", companyId).single();
  if (!leaveRequest) return;

  if (decision === "rejected") {
    await supabase.from("leave_requests").update({ status: "rejected" }).eq("id", leaveRequest.id).eq("company_id", companyId);
    return;
  }

  // Approved at this level.
  const { data: company } = await supabase.from("companies").select("approval_hierarchy_depth").eq("id", companyId).single();
  const { data: employee } = await supabase.from("employees").select("reporting_manager_id").eq("id", leaveRequest.employee_id).single();

  if (step.level === 1 && company?.approval_hierarchy_depth === 2) {
    // Need a second approval — resolve the approver's own manager.
    const { data: approverRow } = await supabase.from("employees").select("reporting_manager_id").eq("id", step.approver_employee_id).single();
    if (approverRow?.reporting_manager_id) {
      await supabase.from("leave_requests").update({ status: "pending_level2" }).eq("id", leaveRequest.id).eq("company_id", companyId);
      await supabase.from("approval_steps").insert({
        entity_type: "leave_request",
        entity_id: leaveRequest.id,
        company_id: companyId,
        level: 2,
        approver_employee_id: approverRow.reporting_manager_id,
        status: "pending"
      });
      return;
    }
  }

  // Fully approved — mark attendance and decrement balance (Module 3 §2.2).
  await supabase.from("leave_requests").update({ status: "approved" }).eq("id", leaveRequest.id).eq("company_id", companyId);

  const dates: string[] = [];
  const cursor = new Date(leaveRequest.start_date);
  const end = new Date(leaveRequest.end_date);
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }
  for (const date of dates) {
    await supabase.from("attendance").upsert(
      {
        employee_id: leaveRequest.employee_id,
        company_id: companyId,
        date,
        status: leaveRequest.is_half_day ? "half_day" : "on_leave"
      },
      { onConflict: "employee_id,date" }
    );
  }

  const decrement = leaveRequest.is_half_day ? 0.5 : dates.length;
  const { data: balance } = await supabase
    .from("leave_balances")
    .select("*")
    .eq("employee_id", leaveRequest.employee_id)
    .eq("leave_type_id", leaveRequest.leave_type_id)
    .maybeSingle();
  if (balance) {
    await supabase.from("leave_balances").update({ balance: balance.balance - decrement }).eq("id", balance.id);
  }
}
