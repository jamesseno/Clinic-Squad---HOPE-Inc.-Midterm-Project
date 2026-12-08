import { NextResponse } from "next/server";
import { getSprint2ApiContext } from "@/lib/sprint2-api";
import { brandingColumns, mapWorkspaceBranding, maximumCompanyNameLength, maximumLogoBytes } from "@/lib/workspace-branding";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const maximumBodyBytes = Math.ceil(maximumLogoBytes / 3) * 4 + 1024;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

async function settingsAccess() {
  const access = await getSprint2ApiContext();
  if (!access.ok) return { response: fail(access.error, access.status) };
  if (access.access.roleCode !== "superadmin") {
    return { response: fail("System Settings requires a Superadmin account.", 403) };
  }
  return { session: access.session };
}

function databaseFailure(error: { code?: string; message: string }) {
  if (["42P01", "PGRST205"].includes(error.code ?? "")) {
    return fail("Apply the Workspace Branding migration in Supabase to enable System Settings.", 503);
  }
  if (["42501", "PGRST116"].includes(error.code ?? "")) {
    return fail("System Settings requires a Superadmin account.", 403);
  }
  console.error("Workspace branding database error:", error.message);
  return fail("Could not load or save workspace branding.", 500);
}

function isLogo(value: unknown): value is string {
  if (typeof value !== "string" || value.length > maximumBodyBytes) return false;
  const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return false;
  const [, format, encoded] = match;
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length > maximumLogoBytes || bytes.toString("base64") !== encoded) return false;

  const signature = format === "png"
    ? Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : Buffer.from([0xff, 0xd8, 0xff]);
  return bytes.length > signature.length && bytes.subarray(0, signature.length).equals(signature);
}

export async function GET() {
  const access = await settingsAccess();
  if (access.response) return access.response;
  const { data, error } = await access.session.from("workspace_branding")
    .select(brandingColumns).eq("singleton", true).single();
  if (error) return databaseFailure(error);
  return NextResponse.json({ branding: mapWorkspaceBranding(data) }, { headers });
}

export async function PATCH(request: Request) {
  const access = await settingsAccess();
  if (access.response) return access.response;
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return fail("Send the settings as JSON.", 415);
  }

  const reader = request.body?.getReader();
  if (!reader) return fail("Enter a company name.", 400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  let payload: unknown;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maximumBodyBytes) {
        await reader.cancel();
        return fail("Choose a PNG or JPEG logo up to 100 KB.", 413);
      }
      chunks.push(value);
    }
    payload = JSON.parse(Buffer.concat(chunks, length).toString("utf8"));
  } catch {
    return fail("Send valid settings data.", 400);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return fail("Send valid settings data.", 400);
  }
  const { companyName, logo } = payload as Record<string, unknown>;
  const name = typeof companyName === "string" ? companyName.trim() : "";
  if (!name || name.length > maximumCompanyNameLength || /[\u0000-\u001f\u007f]/.test(name)) {
    return fail("Enter a company name between 1 and 80 characters.", 400);
  }
  if (logo !== undefined && logo !== null && !isLogo(logo)) {
    return fail("Choose a valid PNG or JPEG logo up to 100 KB.", 400);
  }

  const { data, error } = await access.session.from("workspace_branding")
    .update({ company_name: name, ...(logo === undefined ? {} : { logo }) })
    .eq("singleton", true).select(brandingColumns).single();
  if (error) return databaseFailure(error);
  return NextResponse.json({ branding: mapWorkspaceBranding(data) }, { headers });
}
