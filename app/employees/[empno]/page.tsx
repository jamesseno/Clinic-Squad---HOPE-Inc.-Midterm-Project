import { notFound } from "next/navigation";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import { normalizeEmployeeCode } from "@/lib/job-history-validation";
import EmployeeProfile from "./EmployeeProfile";

interface RouteProps {
  params: Promise<{ empno: string }>;
}

export default async function EmployeeProfilePage({ params }: RouteProps) {
  const empno = normalizeEmployeeCode((await params).empno);
  if (!empno) notFound();

  return (
    <ModuleWorkspace section="Employees">
      <main className={workspaceStyles.content}>
        <EmployeeProfile empno={empno} />
      </main>
    </ModuleWorkspace>
  );
}
