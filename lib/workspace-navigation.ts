export type WorkspaceModuleRoute =
  | { code: "employees"; name: "Employees"; href: "/employees" }
  | { code: "jobs"; name: "Jobs"; href: "/jobs" }
  | { code: "departments"; name: "Departments"; href: "/departments" };

export interface WorkspaceModule {
  id: number | string;
  code: string;
  name: string;
  description: string | null;
  routes?: WorkspaceModuleRoute[];
}

export const employeeListRights = ["add_employee", "edit_employee", "delete_employee"] as const;

export const jobListRights = ["add_job", "edit_job", "delete_job"] as const;
export const departmentListRights = ["view_department", "add_department", "edit_department", "delete_department"] as const;
export const hrListRights = [...employeeListRights, ...jobListRights, ...departmentListRights];

export function attachHRRoutes(modules: WorkspaceModule[], rightCodes: Iterable<string>): WorkspaceModule[] {
  const rights = new Set(rightCodes);
  const routes: WorkspaceModuleRoute[] = [];
  if (employeeListRights.some((right) => rights.has(right))) {
    routes.push({ code: "employees", name: "Employees", href: "/employees" });
  }
  if (jobListRights.some((right) => rights.has(right))) {
    routes.push({ code: "jobs", name: "Jobs", href: "/jobs" });
  }
  if (departmentListRights.some((right) => rights.has(right))) {
    routes.push({ code: "departments", name: "Departments", href: "/departments" });
  }

  return modules.map((module) => {
    if (module.code !== "human_resources") return module;
    return { ...module, routes };
  });
}

export function getWorkspaceModuleHref(module: Pick<WorkspaceModule, "code" | "routes">): string | null {
  if (module.code === "customer") return "/customers";
  if (module.code === "product") return "/management/catalog";
  if (module.code === "pricing") return "/management/pricing";
  if (module.code === "sales") return "/management/orders";
  if (module.code === "reports") return "/reports";
  if (module.code === "human_resources") return module.routes?.[0]?.href ?? null;
  return null;
}
