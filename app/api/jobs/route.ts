import { NextResponse } from "next/server";
import { hasAnyBusinessRight } from "@/lib/business-access";
import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";
import { fail, jobColumns, jobDatabaseFailure, jobView, jobRights, jobSaved, noStore } from "@/lib/job-api";
import { validateJobInput } from "@/lib/job-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasAnyBusinessRight(context.access, jobRights)) return fail("You do not have Job access.", 403);
  const params = new URL(request.url).searchParams;
  if ([...params.keys()].some((key) => !["q", "status"].includes(key) || params.getAll(key).length !== 1)) {
    return fail("Invalid job filters.", 400);
  }
  const status = params.get("status") ?? "active";
  if (!["active", "inactive", "all"].includes(status)) return fail("Choose Active, Inactive, or All.", 400);
  const canViewDeleted = isManager(context.access) && hasRight(context, "delete_job");
  if (status !== "active" && !canViewDeleted) return fail("You cannot view inactive jobs.", 403);

  let query = context.admin.from("job").select("jobcode, jobdesc, is_deleted, stamp").order("jobcode", { ascending: true });
  if (status !== "all") query = query.eq("is_deleted", status === "inactive");
  const { data, error } = await query;
  if (error) return jobDatabaseFailure(error, "job list");
  const search = (params.get("q") ?? "").trim().toLocaleLowerCase();
  const jobs = (data ?? []).filter((job) => [job.jobcode, job.jobdesc].some((value) => value?.toLocaleLowerCase().includes(search))).map((job) => jobView(context, job));
  return NextResponse.json({
    jobs,
    permissions: {
      add: hasRight(context, "add_job"), edit: hasRight(context, "edit_job"), delete: hasRight(context, "delete_job"),
      canViewMetadata: isManager(context.access), canViewDeleted, canRestore: canViewDeleted,
    },
  }, { headers: noStore });
}

export async function POST(request: Request) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_job")) return fail("You cannot add jobs.", 403);
  let payload: unknown;
  try { payload = await request.json(); } catch { return fail("Request body must be valid JSON.", 400); }
  const validation = validateJobInput(payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);
  const { data, error } = await context.session.from("job").insert(validation.value).select(jobColumns).single();
  if (error) return jobDatabaseFailure(error, "job creation");
  return jobSaved(context, data, 201);
}
