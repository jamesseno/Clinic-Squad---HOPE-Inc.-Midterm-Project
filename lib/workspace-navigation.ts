export interface WorkspaceModuleRoute {
  code: "employees";
  name: "Employees";
  href: "/employees";
}

export interface WorkspaceModule {
  id: number;
  code: string;
  name: string;
  description: string | null;
  routes?: WorkspaceModuleRoute[];
}

export const employeeListRights = [
  "add_employee",
  "edit_employee",
  "delete_employee",
  "view_job_history",
  "add_job_history",
  "edit_job_history",
  "delete_job_history",
] as const;

export function attachHRRoutes(modules: WorkspaceModule[], rightCodes: Iterable<string>): WorkspaceModule[] {
  const rights = new Set(rightCodes);
  const routes: WorkspaceModuleRoute[] = employeeListRights.some((right) => rights.has(right))
    ? [{ code: "employees", name: "Employees", href: "/employees" }]
    : [];

  return modules.map((module) => {
    if (module.code !== "human_resources") return module;
    return { ...module, routes };
  });
}

export function getWorkspaceModuleHref(module: Pick<WorkspaceModule, "code" | "routes">): string | null {
  if (module.code === "customer") return "/customers";
  if (module.code === "product") return "/products";
  if (module.code === "human_resources") return module.routes?.[0]?.href ?? null;
  return null;
}
