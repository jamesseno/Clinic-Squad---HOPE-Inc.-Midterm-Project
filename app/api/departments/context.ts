import { checkAppUserAccess } from "@/lib/auth-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type { DepartmentRight } from "./logic";

export type DepartmentApiContext =
  | { ok: true; session: Awaited<ReturnType<typeof createClient>>; rights: ReadonlySet<DepartmentRight> }
  | { ok: false; status: number; error: string };

const departmentRights = new Set<DepartmentRight>([
  "view_department",
  "add_department",
  "edit_department",
  "delete_department",
]);

export async function getDepartmentContext(): Promise<DepartmentApiContext> {
  try {
    const session = await createClient();
    const admin = createAdminClient();
    const { data: { user }, error: authError } = await session.auth.getUser();
    if (authError || !user) return { ok: false, status: 401, error: "Sign in to continue." };

    const account = await checkAppUserAccess(admin, { userId: user.id });
    if (!account.ok) return account;

    const [rolePermissions, userPermissions] = await Promise.all([
      admin.from("role_permission").select("right_id").eq("role_id", account.profile.role_id),
      admin.from("user_permission").select("right_id").eq("user_id", user.id).eq("is_deleted", false),
    ]);
    if (rolePermissions.error || userPermissions.error) {
      console.error("Department permission lookup failed.");
      return { ok: false, status: 500, error: "Could not verify your permissions." };
    }

    const rightIds = [...new Set([
      ...(rolePermissions.data ?? []).map((row) => row.right_id),
      ...(userPermissions.data ?? []).map((row) => row.right_id),
    ])];
    if (rightIds.length === 0) return { ok: true, session, rights: new Set() };

    const { data: rows, error } = await admin
      .from("rights_catalog")
      .select("right_code")
      .in("right_id", rightIds)
      .eq("is_active", true);
    if (error) {
      console.error("Department rights catalogue lookup failed.");
      return { ok: false, status: 500, error: "Could not verify your permissions." };
    }

    const rights = new Set<DepartmentRight>(
      (rows ?? []).flatMap((row) => departmentRights.has(row.right_code as DepartmentRight)
        ? [row.right_code as DepartmentRight]
        : []),
    );
    return { ok: true, session, rights };
  } catch (error) {
    console.error(
      "Department API configuration error:",
      error instanceof Error ? error.message : "Unknown error.",
    );
    return { ok: false, status: 500, error: "The workspace is not configured on the server." };
  }
}
