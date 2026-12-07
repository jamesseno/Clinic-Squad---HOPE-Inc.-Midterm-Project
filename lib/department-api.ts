import { NextResponse } from "next/server";
import { isManager, type Sprint2ApiContext } from "@/lib/sprint2-api";

export const departmentColumns = "deptcode, deptname";
const headers = { "Cache-Control": "no-store" };

export async function departmentSaved(
  context: Sprint2ApiContext,
  department: { deptcode: string; deptname: string | null },
  status = 200,
) {
  if (!isManager(context.access)) {
    return NextResponse.json({ department }, { status, headers });
  }

  const { data, error } = await context.admin
    .from("department").select("deptcode, deptname, is_deleted, stamp")
    .eq("deptcode", department.deptcode).maybeSingle();
  if (error || !data) {
    return NextResponse.json({ error: "The saved department could not be verified." }, { status: 500, headers });
  }
  return NextResponse.json({ department: data }, { status, headers });
}
