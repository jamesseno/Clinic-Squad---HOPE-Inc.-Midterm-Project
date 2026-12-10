import { NextResponse } from "next/server";
import { checkAppUserAccess } from "@/lib/auth-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { brandingColumns, mapWorkspaceBranding } from "@/lib/workspace-branding";
import { attachHRRoutes, hrListRights } from "@/lib/workspace-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

export async function GET() {
  let supabase: Awaited<ReturnType<typeof createClient>>;
  let admin: ReturnType<typeof createAdminClient>;

  try {
    supabase = await createClient();
    admin = createAdminClient();
  } catch (configError) {
    console.error("Dashboard configuration error:", configError);
    return NextResponse.json(
      { error: "The workspace is not configured on the server." },
      { status: 500, headers: noStore },
    );
  }

  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return NextResponse.json(
      { error: "Sign in to continue." },
      { status: 401, headers: noStore },
    );
  }

  const access = await checkAppUserAccess(admin, { userId: user.id });
  if (!access.ok) {
    await supabase.auth.signOut();
    return NextResponse.json(
      { error: access.error },
      { status: access.status, headers: noStore },
    );
  }

  const profile = await admin
    .from("app_user")
    .select("first_name, last_name, role_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profile.error || !profile.data) {
    console.error("Dashboard profile lookup failed:", profile.error?.message ?? "No profile row.");
    return NextResponse.json(
      { error: "Could not load your workspace." },
      { status: 500, headers: noStore },
    );
  }

  const roleResult = await admin
    .from("app_role")
    .select("role_code")
    .eq("role_id", profile.data.role_id)
    .maybeSingle();

  if (roleResult.error || !roleResult.data) {
    console.error("Dashboard role lookup failed:", roleResult.error?.message ?? "No role row.");
    return NextResponse.json(
      { error: "Could not verify your workspace role." },
      { status: 500, headers: noStore },
    );
  }

  const roleCode = roleResult.data.role_code as "superadmin" | "admin" | "user";
  const isManager = roleCode === "admin" || roleCode === "superadmin";

  const allModulesResult = await admin
    .from("module")
    .select("module_id, module_code, module_name, description, display_order")
    .eq("is_active", true)
    .neq("module_code","dashboard_access")
    .order("display_order", { ascending: true });

  if (allModulesResult.error) {
    console.error("Dashboard module lookup failed:", allModulesResult.error.message);
    return NextResponse.json(
      { error: "Could not load workspace modules." },
      { status: 500, headers: noStore },
    );
  }

  let visibleModules = allModulesResult.data ?? [];
  let hrRightCodes: string[] = [];
  if (roleCode === "superadmin") {
    const hrRightsResult = await admin
      .from("rights_catalog")
      .select("right_id, right_code")
      .in("right_code", [...hrListRights])
      .eq("is_active", true);

    if (hrRightsResult.error) {
      console.error("Dashboard HR rights lookup failed:", hrRightsResult.error.message);
    } else {
      const hrRightIds = (hrRightsResult.data ?? []).map((row) => row.right_id);
      if (hrRightIds.length > 0) {
        const [roleHRRightsResult, userHRRightsResult] = await Promise.all([
          admin
            .from("role_permission")
            .select("right_id")
            .eq("role_id", profile.data.role_id)
            .in("right_id", hrRightIds),
          admin
            .from("user_permission")
            .select("right_id")
            .eq("user_id", user.id)
            .eq("is_deleted", false)
            .in("right_id", hrRightIds),
        ]);

        if (roleHRRightsResult.error || userHRRightsResult.error) {
          console.error(
            "Dashboard HR permission lookup failed:",
            roleHRRightsResult.error?.message ?? userHRRightsResult.error?.message,
          );
        } else {
          const assignedIds = new Set([
            ...(roleHRRightsResult.data ?? []).map((row) => row.right_id),
            ...(userHRRightsResult.data ?? []).map((row) => row.right_id),
          ]);
          hrRightCodes = (hrRightsResult.data ?? [])
            .filter((row) => assignedIds.has(row.right_id))
            .map((row) => row.right_code);
        }
      }
    }
  } else {
    const [roleRightsResult, userRightsResult] = await Promise.all([
      admin
        .from("role_permission")
        .select("right_id")
        .eq("role_id", profile.data.role_id),
      admin
        .from("user_permission")
        .select("right_id")
        .eq("user_id", user.id)
        .eq("is_deleted", false),
    ]);

    if (roleRightsResult.error || userRightsResult.error) {
      console.error(
        "Dashboard permission lookup failed:",
        roleRightsResult.error?.message ?? userRightsResult.error?.message,
      );
      return NextResponse.json(
        { error: "Could not verify your module permissions." },
        { status: 500, headers: noStore },
      );
    }

    const rightIds = [
      ...new Set([
        ...(roleRightsResult.data ?? []).map((row) => row.right_id),
        ...(userRightsResult.data ?? []).map((row) => row.right_id),
      ]),
    ];
    const rightsResult = rightIds.length > 0
      ? await admin
        .from("rights_catalog")
        .select("module_id, right_code")
        .in("right_id", rightIds)
        .eq("is_active", true)
      : { data: [], error: null };

    if (rightsResult.error) {
      console.error("Dashboard rights catalogue lookup failed:", rightsResult.error.message);
      return NextResponse.json(
        { error: "Could not verify your module permissions." },
        { status: 500, headers: noStore },
      );
    }

    const rights = rightsResult.data ?? [];
    const moduleIds = new Set(rights.map((row) => row.module_id));
    visibleModules = visibleModules.filter((module) =>
      moduleIds.has(module.module_id)
      || (roleCode === "admin" && ["product","sales","pricing"].includes(module.module_code))
      || (module.module_code === "pricing" && rights.some(right => ["view_price","add_price","edit_price","delete_price"].includes(right.right_code))),
    );
    hrRightCodes = rights.map((row) => row.right_code);
  }

  const workspaceModules = attachHRRoutes(
    visibleModules.map((module) => ({
      id: module.module_id,
      code: module.module_code,
      name: module.module_name,
      description: module.description,
    })),
    hrRightCodes,
  );

  // Sales already allows managers to read transactions independently of the module catalogue.
  if (isManager && !workspaceModules.some((module) => module.code === "sales")) {
    workspaceModules.push({
      id: "sales",
      code: "sales",
      name: "Sales",
      description: "Sales records and transactions.",
    });
  }

  let pendingApprovals: number | null = null;
  if (isManager) {
    const pendingResult = await admin
      .from("app_user")
      .select("id", { count: "exact", head: true })
      .eq("account_status", "pending")
      .eq("is_blocked", false);

    if (!pendingResult.error) pendingApprovals = pendingResult.count;
  }

  const { data: branding } = await supabase.from("workspace_branding")
    .select(brandingColumns).eq("singleton", true).maybeSingle();

  return NextResponse.json(
    {
      user: {
        id: user.id,
        email: user.email ?? access.profile.email,
        firstName: profile.data.first_name,
        lastName: profile.data.last_name,
      },
      role: roleCode,
      modules: workspaceModules,
      pendingApprovals,
      ...(branding ? { branding: mapWorkspaceBranding(branding) } : {}),
    },
    { status: 200, headers: noStore },
  );
}
