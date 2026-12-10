import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicAuthClient } from "@/lib/supabase/public-auth";

const noStore = { "Cache-Control": "no-store" } as const;

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return errorResponse("Enter your email and verification code.", 400);
  }

  const { email: address, code, action } = body as Record<string, unknown>;
  const email = typeof address === "string" ? address.trim().toLowerCase() : "";
  const resend = action === "resend";
  if (email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (!resend && (typeof code !== "string" || !/^\d{6}$/.test(code)))) {
    return errorResponse("Enter a valid email address and six-digit code.", 400);
  }

  let admin: ReturnType<typeof createAdminClient>;
  let auth: ReturnType<typeof createPublicAuthClient>;
  try {
    admin = createAdminClient();
    auth = createPublicAuthClient();
  } catch {
    return errorResponse("Email verification is not configured. Contact your administrator.", 503);
  }

  const { data: profile, error: profileError } = await admin
    .from("app_user")
    .select("id, account_status, is_blocked")
    .eq("email", email)
    .maybeSingle();
  if (profileError) {
    return errorResponse("Could not check your registration. Please try again.", 503);
  }
  if (!profile || profile.is_blocked || profile.account_status !== "pending") {
    return errorResponse("This email address has no pending registration.", 409);
  }

  if (resend) {
    const { error } = await auth.auth.resend({ type: "signup", email });
    if (error?.status === 429) {
      return errorResponse("Wait a minute before requesting a new code.", 429);
    }
    if (error) return errorResponse("Could not send a new code. Please try again.", 400);
    return NextResponse.json({ message: "Check your email for a new code." }, { headers: noStore });
  }

  const { data, error } = await auth.auth.verifyOtp({ type: "signup", email, token: code as string });
  if (error?.status === 429) {
    return errorResponse("Too many attempts. Wait a minute and try again.", 429);
  }
  const verifiedUser = data.user;
  if (error || !verifiedUser || verifiedUser.id !== profile.id || !verifiedUser.email_confirmed_at) {
    return errorResponse("That code is invalid or expired. Try again or request a new code.", 400);
  }

  await auth.auth.signOut({ scope: "local" });
  return NextResponse.json({
    message: "Email verified. Your account is pending admin approval.",
  }, { headers: noStore });
}
