import { NextResponse } from "next/server";
import { isManager, mapBusinessDatabaseError, type Sprint2ApiContext } from "@/lib/sprint2-api";

export const jobRights = ["add_job", "edit_job", "delete_job"] as const;
export const noStore = { "Cache-Control": "no-store" } as const;
export const jobColumns = "jobcode, jobdesc";

export interface JobRow { jobcode: string; jobdesc: string | null; is_deleted: boolean; stamp: string | null }

export function jobView(context: Sprint2ApiContext, job: JobRow) {
  return isManager(context.access) ? job : { jobcode: job.jobcode, jobdesc: job.jobdesc };
}

export function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, { status, headers: noStore });
}

export function jobDatabaseFailure(error: { code?: string; message?: string }, operation: string) {
  if (error.code === "55000") return fail("This job is inactive. Reload the list before editing.", 409);
  if (error.code === "23503") return fail("This job is referenced by related records.", 409);
  const mapped = mapBusinessDatabaseError(error, operation);
  return fail(mapped.error, mapped.status);
}

// Authenticated HR writes may return only the granted business columns (#266).
export async function jobSaved(context: Sprint2ApiContext, job: { jobcode: string; jobdesc: string | null }, status = 200) {
  if (!isManager(context.access)) return NextResponse.json({ job: { jobcode: job.jobcode, jobdesc: job.jobdesc } }, { status, headers: noStore });
  const { data, error } = await context.admin.from("job").select("jobcode, jobdesc, is_deleted, stamp").eq("jobcode", job.jobcode).maybeSingle();
  if (error) return jobDatabaseFailure(error, "job audit lookup");
  if (!data) return fail("The saved job could not be verified.", 500);
  return NextResponse.json({ job: data }, { status, headers: noStore });
}
