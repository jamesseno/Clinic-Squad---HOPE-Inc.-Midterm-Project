import { NextResponse } from "next/server";
import { checkAppUserAccess, requiresPasswordSetup } from "@/lib/auth-access";
import { validateSetPassword } from "@/lib/auth-validation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { createPublicAuthClient } from "@/lib/supabase/public-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function errorResponse(
  error: string,
  status: number,
  fieldErrors?: Record<string, string>,
) {
  const body = fieldErrors ? { error, fieldErrors } : { error };
  return NextResponse.json(body, { status, headers: noStore });
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }

  const validation = validateSetPassword(payload);
  if (!validation.ok) {
    return errorResponse(validation.error, 400, validation.fieldErrors);
  }

  let supabase: Awaited<ReturnType<typeof createClient>>;
  let admin: ReturnType<typeof createAdminClient>;
  try {
    supabase = await createClient();
    admin = createAdminClient();
  } catch (configError) {
    console.error("Password setup configuration error:", configError);
    return errorResponse("Authentication is not configured on the server.", 500);
  }

  const authorization = request.headers.get("authorization");
  const inviteToken = authorization?.match(/^Bearer ([^ ]+)$/i)?.[1];
  if (authorization && (!inviteToken || inviteToken.length > 8192)) {
    return errorResponse("Sign in before setting a password.", 401);
  }
  const { data: { user }, error: userError } = inviteToken
    ? await createPublicAuthClient().auth.getUser(inviteToken)
    : await supabase.auth.getUser();

  if (userError || !user) {
    return errorResponse("Sign in before setting a password.", 401);
  }

  const access = await checkAppUserAccess(admin, { userId: user.id });
  if (!access.ok) {
    if (!inviteToken) await supabase.auth.signOut({ scope: "local" });
    return errorResponse(access.error, access.status);
  }

  if (!requiresPasswordSetup(user.user_metadata)) {
    return errorResponse("Password setup is unavailable. Request a reset link to change your password.", 403);
  }

  const data = { password_setup_required: false, password_set_at: new Date().toISOString() };
  const { error: updateError } = inviteToken
    ? await admin.auth.admin.updateUserById(user.id, {
      password: validation.value.password,
      user_metadata: { ...user.user_metadata, ...data },
    })
    : await supabase.auth.updateUser({ password: validation.value.password, data });

  if (updateError) {
    const message = updateError.message.toLowerCase();
    if (message.includes("password")) {
      return errorResponse("Password does not meet the required rules.", 400, {
        password: "Password does not meet the required rules.",
      });
    }
    console.error("Supabase password update failed:", updateError.message);
    return errorResponse("We could not set your password. Please try again.", 500);
  }

  return NextResponse.json(
    {
      message: "Password set successfully.",
      account_status: "active",
      requiresPasswordSetup: false,
    },
    { status: 200, headers: noStore },
  );
}
