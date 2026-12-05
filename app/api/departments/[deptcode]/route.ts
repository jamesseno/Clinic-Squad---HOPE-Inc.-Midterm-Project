import { NextResponse } from "next/server";
import { getDepartmentContext } from "../context";
import { setDepartmentDeleted, updateDepartment } from "../logic";
import { departmentStore } from "../store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface RouteContext {
  params: Promise<{ deptcode: string }>;
}

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

async function parsePayload(request: Request): Promise<{ ok: true; payload: unknown } | { ok: false }> {
  try {
    return { ok: true, payload: await request.json() };
  } catch {
    return { ok: false };
  }
}

export async function PATCH(request: Request, route: RouteContext) {
  const { deptcode } = await route.params;
  const parsed = await parsePayload(request);
  if (!parsed.ok) return fail("Request body must be valid JSON.", 400);

  const context = await getDepartmentContext();
  if (!context.ok) return fail(context.error, context.status);
  const result = await updateDepartment(context.rights, departmentStore(context.session), deptcode, parsed.payload);
  return NextResponse.json(result.body, { status: result.status, headers: noStore });
}

export async function DELETE(_request: Request, route: RouteContext) {
  const { deptcode } = await route.params;
  const context = await getDepartmentContext();
  if (!context.ok) return fail(context.error, context.status);
  const result = await setDepartmentDeleted(context.rights, departmentStore(context.session), deptcode, true);
  return NextResponse.json(result.body, { status: result.status, headers: noStore });
}

export async function POST(_request: Request, route: RouteContext) {
  const { deptcode } = await route.params;
  const context = await getDepartmentContext();
  if (!context.ok) return fail(context.error, context.status);
  const result = await setDepartmentDeleted(context.rights, departmentStore(context.session), deptcode, false);
  return NextResponse.json(result.body, { status: result.status, headers: noStore });
}
