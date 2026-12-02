import { NextResponse } from "next/server";
import { getDepartmentContext } from "./context";
import { departmentStore } from "./store";
import {
  createDepartment,
  listDepartments,
  type DepartmentStatus,
} from "./logic";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function GET(request: Request) {
  const context = await getDepartmentContext();
  if (!context.ok) return fail(context.error, context.status);

  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status") ?? "active";
  if (rawStatus !== "active" && rawStatus !== "inactive" && rawStatus !== "all") {
    return fail("Choose Active, Inactive, or All.", 400);
  }

  const result = await listDepartments(context.rights, rawStatus as DepartmentStatus, url.searchParams.get("q") ?? "", departmentStore(context.session));
  return NextResponse.json(result.body, { status: result.status, headers: noStore });
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("Request body must be valid JSON.", 400);
  }

  const context = await getDepartmentContext();
  if (!context.ok) return fail(context.error, context.status);
  const result = await createDepartment(context.rights, departmentStore(context.session), payload);
  return NextResponse.json(result.body, { status: result.status, headers: noStore });
}
