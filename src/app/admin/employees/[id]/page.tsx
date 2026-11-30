import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { EmployeeDetailActions } from "@/components/admin/EmployeeDetailActions";
import { UploadEmployeeDocument } from "@/components/admin/UploadEmployeeDocument";
import { EditEmployeeDetails } from "@/components/admin/EditEmployeeDetails";
import { BackButton } from "@/components/layout/BackButton";
import { EmployeeDocumentLink } from "@/components/app/EmployeeDocumentLink";
import { COMPENSATION_FIELDS } from "@/lib/compensation";

export const revalidate = 0;

export default async function EmployeeDetailPage({ params }: { params: { id: string } }) {
  const supabase = createClient();
  const { data: employee } = await supabase
    .from("employees")
    .select("*, departments!employees_department_id_fkey(name), titles!employees_title_id_fkey(name), reporting_manager:reporting_manager_id(name)")
    .eq("id", params.id)
    .single();

  if (!employee) notFound();
  const { data: compensation } = await supabase.from("employee_compensation").select(COMPENSATION_FIELDS.join(", ")).eq("employee_id", params.id).maybeSingle();
  Object.assign(employee, compensation ?? {});

  const [{ data: departments }, { data: titles }, { data: managers }] = await Promise.all([
    supabase.from("departments").select("id, name").eq("company_id", employee.company_id).eq("is_active", true).order("name"),
    supabase.from("titles").select("id, name").eq("company_id", employee.company_id).eq("is_active", true).order("name"),
    supabase.from("employees").select("id, name").eq("company_id", employee.company_id).eq("status", "active").order("name")
  ]);
  const { data: company } = await supabase.from("companies").select("plan_id").eq("id", employee.company_id).maybeSingle();
  const { data: plan } = company?.plan_id ? await supabase.from("subscription_plans").select("feature_bundle").eq("id", company.plan_id).maybeSingle() : { data: null };
  const { data: savedPayrollSettings } = plan?.feature_bundle?.payroll === true ? await supabase.from("company_payroll_settings").select("*").eq("company_id", employee.company_id).maybeSingle() : { data: null };
  const payrollSettings = plan?.feature_bundle?.payroll === true ? (savedPayrollSettings ?? { basic_enabled: true, hra_enabled: true, bonus_enabled: false, special_allowance_enabled: false, other_allowance_enabled: false, tax_deduction_enabled: false, professional_tax_enabled: false, other_deductions_enabled: false, tds_enabled: false }) : null;

  const { data: documents } = await supabase
    .from("employee_documents")
    .select("*")
    .eq("employee_id", params.id);

  return (
    <div className="max-w-3xl space-y-6">
      <BackButton href="/admin/employees" label="Back to Employees" />
      <div className="flex items-center gap-4">
        {employee.profile_photo_url ? (
          <img src={employee.profile_photo_url} alt={`${employee.name}'s profile`} className="h-20 w-20 rounded-full object-cover" />
        ) : (
          <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-pastel-sky text-2xl font-bold text-ink-700">{employee.name.slice(0, 1)}</div>
        )}
        <div>
          <h1 className="text-2xl font-bold text-ink-900">{employee.name}</h1>
          <p className="text-sm text-ink-500">{employee.employee_code} · {employee.email}</p>
        </div>
      </div>

      <EditEmployeeDetails employee={employee} payrollSettings={payrollSettings} departments={departments ?? []} titles={titles ?? []} managers={managers ?? []} />

      <div className="card">
        <h2 className="font-semibold text-ink-900">Flags</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className="badge bg-pastel-sky text-ink-700">{employee.hierarchy_role ?? (employee.reporting_manager_id ? (employee.is_director ? "Director" : employee.is_manager ? "Manager" : "Employee") : "CEO")}</span>
          {employee.is_finance && <span className="badge bg-pastel-mint text-ink-700">Finance ({employee.finance_scope})</span>}
          {employee.is_hr && <span className="badge bg-pastel-lilac text-ink-700">HR</span>}
          {employee.is_operations && <span className="badge bg-pastel-sky text-ink-700">Operations</span>}
          {employee.is_support && <span className="badge bg-pastel-lemon text-ink-700">Support</span>}
          {employee.is_software_engineer && <span className="badge bg-pastel-sky text-ink-700">Software Engineer</span>}
          {employee.is_sales && <span className="badge bg-pastel-lemon text-ink-700">Sales</span>}
          {!employee.is_manager && !employee.is_director && !employee.is_finance && !employee.is_hr && !employee.is_operations && !employee.is_support && !employee.is_software_engineer && !employee.is_sales && (
            <span className="text-sm text-ink-400">No special flags</span>
          )}
        </div>
      </div>

      <div className="card">
        <h2 className="font-semibold text-ink-900">Documents</h2>
        <UploadEmployeeDocument employeeId={params.id} companyId={employee.company_id} />
        <div className="mt-3 space-y-2">
          {documents?.map((d) => (
            <div key={d.id} className="flex items-center justify-between text-sm">
              <span>{d.document_type}</span>
              <EmployeeDocumentLink fileUrl={d.file_url} />
            </div>
          ))}
          {!documents?.length && <p className="text-sm text-ink-400">No documents uploaded.</p>}
        </div>
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold text-ink-900">Actions</h2>
        <EmployeeDetailActions employeeId={employee.id} status={employee.status} />
      </div>
    </div>
  );
}
