import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";
import { fail, jobColumns, jobDatabaseFailure, jobSaved } from "@/lib/job-api";
import { isJobCode, validateJobInput } from "@/lib/job-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
interface RouteContext { params: Promise<{ jobcode: string }> }

async function updateJob(request: Request, route: RouteContext, action: "edit" | "delete" | "restore") {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, action === "edit" ? "edit_job" : "delete_job")
    || (action === "restore" && !isManager(context.access))) return fail(`You cannot ${action} jobs.`, 403);
  const { jobcode } = await route.params;
  if (!isJobCode(jobcode)) return fail("Enter a valid Job Code (up to 4 characters).", 400);

  let value: { jobdesc: string } | { is_deleted: boolean };
  if (action === "edit") {
    let payload: unknown;
    try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
    const validation = validateJobInput(payload, true);
    if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);
    value = validation.value;
  } else {
    if ((await request.text()).trim()) return fail("This action does not accept a request body.", 400);
    value = { is_deleted: action === "delete" };
  }

  // shortcut: state checks precede the write; use a guarded RPC if concurrent archive/edit needs atomic rejection.
  const { data: current, error: lookupError } = await context.admin.from("job").select("jobcode, is_deleted").eq("jobcode", jobcode).maybeSingle();
  if (lookupError) return jobDatabaseFailure(lookupError, "job lookup");
  if (!current || (action === "edit" && current.is_deleted) || (action === "delete" && current.is_deleted && !isManager(context.access))) {
    return fail("Job not found.", 404);
  }
  if (action !== "edit" && current.is_deleted === (action === "delete")) {
    return fail(action === "delete" ? "Job is already inactive." : "Job is already active.", 409);
  }

  const { data, error } = await context.session.from("job").update(value).eq("jobcode", jobcode).select(jobColumns).maybeSingle();
  if (error) return jobDatabaseFailure(error, `job ${action}`);
  if (!data) return fail("Job not found.", 404);
  return jobSaved(context, data);
}

export async function PATCH(request: Request, route: RouteContext) { return updateJob(request, route, "edit"); }
export async function DELETE(request: Request, route: RouteContext) { return updateJob(request, route, "delete"); }
export async function POST(request: Request, route: RouteContext) { return updateJob(request, route, "restore"); }
