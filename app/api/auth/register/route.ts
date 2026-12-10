import { NextResponse } from "next/server";
import { validateRegistration, type RegistrationFieldErrors } from "@/lib/registration";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicAuthClient } from "@/lib/supabase/public-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function errorResponse(error: string, status: number, fieldErrors?: RegistrationFieldErrors) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorResponse("Request body must be valid JSON.", 400);
  }

  const validation = validateRegistration(payload);
  if (!validation.ok) {
    return errorResponse(validation.error, 400, validation.fieldErrors);
  }

  const { firstName, lastName, email, phone, password } = validation.value;
  let admin: ReturnType<typeof createAdminClient>;
  let auth: ReturnType<typeof createPublicAuthClient>;
  try {
    admin = createAdminClient();
    auth = createPublicAuthClient();
  } catch {
    return errorResponse("Registration is not configured on the server.", 503);
  }

  const { data: role, error: roleError } = await admin
    .from("app_role")
    .select("role_id")
    .eq("role_code", "user")
    .maybeSingle();
  if (roleError || !role) {
    console.error("Standard user role is unavailable", roleError?.code);
    return errorResponse("Registration is not configured on the server.", 503);
  }

  const { data: existing, error: lookupError } = await admin
    .from("app_user")
    .select("id, account_status, is_blocked")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) {
    console.error("Registration profile lookup failed", lookupError.code);
    return errorResponse("Registration failed. Please try again.", 500);
  }

  let userId: string;
  if (existing) {
    const { data, error } = await admin.auth.admin.getUserById(existing.id);
    if (error || !data.user) {
      return errorResponse("Could not verify account status. Please try again.", 503);
    }
    if (data.user.email_confirmed_at || existing.account_status !== "pending" || existing.is_blocked ||
        data.user.email?.toLowerCase() !== email) {
      return errorResponse("An account with this email already exists.", 409);
    }
    // Let the applicant return to the code form without changing their password.
    userId = existing.id;
  } else {
    const { data, error } = await auth.auth.signUp({
      email,
      password,
      options: {
        data: {
          first_name: firstName,
          last_name: lastName,
          full_name: `${firstName} ${lastName}`,
          password_setup_required: false,
          ...(phone ? { phone } : {}),
        },
      },
    });
    if (error) {
      if (error.status === 429) {
        return errorResponse("Too many attempts. Wait a minute and try again.", 429);
      }
      if (error.code === "user_already_exists" || error.code === "email_exists") {
        return errorResponse("An account with this email already exists.", 409);
      }
      if (error.code === "weak_password") {
        return errorResponse("Password does not meet the required rules.", 400, {
          password: "Password does not meet the required rules.",
        });
      }
      console.error("Supabase signup failed", error.code);
      return errorResponse("Could not send a verification email. Please try again.", 500);
    }

    if (data.session) {
      // Without provider-side confirmation Supabase may issue a session immediately.
      // Treat that configuration as unavailable before creating a workspace profile.
      await auth.auth.signOut({ scope: "local" });
      return errorResponse("Email verification is not configured. Contact your administrator.", 503);
    }
    if (!data.user || data.user.identities?.length === 0 || data.user.email_confirmed_at) {
      return errorResponse("An account with this email already exists.", 409);
    }
    userId = data.user.id;

    const { error: profileError } = await admin.from("app_user").upsert({
      id: userId,
      email,
      first_name: firstName,
      last_name: lastName,
      role_id: role.role_id,
      account_status: "pending",
      is_blocked: false,
    }, { onConflict: "id", ignoreDuplicates: true });
    if (profileError) {
      console.error("Registration profile insert failed", profileError.code);
      return errorResponse("Could not save the registration. Please try again.", 500);
    }
  }

  return NextResponse.json({
    message: existing ? "Enter your verification code, or request a new one." : "Check your email for your verification code.",
    account_status: "pending",
    requiresEmailConfirmation: true,
    user: { id: userId, email },
  }, { status: existing ? 200 : 201, headers: noStore });
}
