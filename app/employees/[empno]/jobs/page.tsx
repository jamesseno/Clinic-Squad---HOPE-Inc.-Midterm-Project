import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";
import { normalizeEmployeeCode } from "@/lib/job-history-validation";
import JobHistoryManager from "./JobHistoryManager";

interface RouteProps {
  params: Promise<{ empno: string }>;
}

export default async function EmployeeJobHistoryPage({ params }: RouteProps) {
  const empno = normalizeEmployeeCode((await params).empno);
  if (!empno) notFound();

  const context = await getSprint2ApiContext();
  if (!context.ok) {
    if (context.status === 401) redirect("/");
    notFound();
  }

  const { data: employee, error: employeeError } = await context.admin
    .from("employee")
    .select("empno, is_deleted, sepdate")
    .eq("empno", empno)
    .maybeSingle();
  if (employeeError) {
    console.error("Job History Employee lookup failed:", employeeError.code ?? "unknown");
    notFound();
  }
  if (!employee) notFound();
  const canViewEmployeeMetadata = isManager(context.access) && hasRight(context, "delete_employee");
  if (!canViewEmployeeMetadata && (employee.is_deleted || employee.sepdate)) notFound();
  const employeeIsActive = !employee.is_deleted;

  const permissions = {
    view: hasRight(context, "view_job_history"),
    add: employeeIsActive && hasRight(context, "add_job_history"),
    edit: employeeIsActive && hasRight(context, "edit_job_history"),
    delete: hasRight(context, "delete_job_history"),
    canViewDeleted: isManager(context.access),
    canRestore: !employee.is_deleted && isManager(context.access) && hasRight(context, "delete_job_history"),
  };
  if (!Object.values(permissions).some(Boolean)) notFound();

  return (
    <ModuleWorkspace section="Employees">
      <main className={workspaceStyles.content}>
        <header className={workspaceStyles.heading}>
          <div>
            <p className={workspaceStyles.eyebrow}>Human Resources / Employees / {empno}</p>
            <h1>Job history</h1>
            <p>Assignments are ordered by effective date. The current assignment is the latest non-future entry.</p>
          </div>
          <Link className={workspaceStyles.secondary} href="/employees">Back to employees</Link>
        </header>
        <JobHistoryManager
          empno={empno}
          permissions={permissions}
        />
      </main>
    </ModuleWorkspace>
  );
}
