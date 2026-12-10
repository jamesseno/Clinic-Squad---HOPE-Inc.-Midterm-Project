import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const origin = process.env.APP_ORIGIN ?? "http://localhost:3000";
const mailpit = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

if (!url || !anonKey || !serviceRoleKey) {
  throw new Error(
    "Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY before running this script.",
  );
}

for (const endpoint of [url, origin, mailpit]) {
  if (!["localhost", "127.0.0.1"].includes(new URL(endpoint).hostname)) {
    throw new Error("Run the registration verification against a local app and Supabase Mailpit only.");
  }
}

const email = `verify-${Date.now()}@gmail.com`;
const password = "RegistrationTest123!";
const payload = {
  name: "Registration Verifier",
  email,
  phone: "+1 555 0100",
  password,
  confirmPassword: password,
  terms: true,
};

const admin = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});
const anon = createClient(url, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

let createdUserId = null;

function check(condition, message) {
  if (!condition) throw new Error(message);
  console.log(`✓ ${message}`);
}

async function post(body, suffix = "") {
  const response = await fetch(`${origin}/api/auth/register${suffix}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await response.json();
  return { status: response.status, json, cookies: response.headers.getSetCookie() };
}

async function readCode(previousMessageId) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const response = await fetch(new URL("/api/v1/messages", mailpit));
    if (!response.ok) throw new Error("Could not read local Mailpit messages.");
    const { messages } = await response.json();
    const matching = messages.find((message) =>
      message.ID !== previousMessageId
      && message.To.some((recipient) => recipient.Address.toLowerCase() === email)
      && message.Subject === "Your Hope account verification code"
    );
    if (matching) {
      const detail = await fetch(new URL(`/api/v1/message/${matching.ID}`, mailpit));
      if (!detail.ok) throw new Error("Could not read the verification email.");
      const { HTML } = await detail.json();
      const code = HTML.match(/<strong>(\d{6})<\/strong>/)?.[1];
      if (code) return { code, messageId: matching.ID };
      throw new Error("The verification email did not include a six-digit code.");
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error("Mailpit did not receive the verification email.");
}

async function run() {
  const override = await post({ ...payload, account_status: "active", role: "superadmin" });
  check(override.status === 400, "server-controlled fields are rejected (HTTP 400)");

  const registration = await post(payload);
  check(registration.status === 201, `registration succeeded (HTTP ${registration.status})`);
  check(
    registration.json.account_status === "pending",
    "API response reports account_status=pending",
  );

  createdUserId = registration.json.user?.id ?? null;
  check(Boolean(createdUserId), "API returned a user id");

  check(registration.json.requiresEmailConfirmation === true, "signup requires email confirmation");
  check(registration.cookies.length === 0, "signup does not issue application session cookies");

  const duplicate = await post(payload);
  check(duplicate.status === 200 && duplicate.json.user.id === createdUserId, "unverified registration can return to the code form");
  const unconfirmedLogin = await anon.auth.signInWithPassword({ email, password });
  check(unconfirmedLogin.error?.code === "email_not_confirmed", "Supabase rejects sign-in before email confirmation");
  const invalid = await post({ action: "verify", email, code: "wrong" }, "/verify");
  check(invalid.status === 400, "malformed verification codes are rejected");
  const firstMessage = await readCode();
  // The local Auth configuration allows one signup email per second per address.
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const resent = await post({ action: "resend", email }, "/verify");
  check(resent.status === 200, "applicant can request a replacement code");
  const { code } = await readCode(firstMessage.messageId);
  const incorrectCode = code === "123456" ? "123457" : "123456";
  const incorrect = await post({ action: "verify", email, code: incorrectCode }, "/verify");
  check(incorrect.status === 400, "a wrong six-digit verification code is rejected");

  const verified = await post({ action: "verify", email, code }, "/verify");
  check(verified.status === 200, "the code from the delivered email verifies the address");
  check(verified.cookies.length === 0, "email verification does not issue application session cookies");
  const { data: confirmed } = await admin.auth.admin.getUserById(createdUserId);
  check(Boolean(confirmed.user?.email_confirmed_at), "Supabase records email confirmation");
  const repeated = await post({ action: "verify", email, code }, "/verify");
  check(repeated.status === 400, "a used code cannot be verified again");
  const verifiedDuplicate = await post(payload);
  check(verifiedDuplicate.status === 409, "confirmed duplicate email rejected (HTTP 409)");

  const { data: profile, error: profileError } = await admin
    .from("app_user")
    .select("id, email, first_name, last_name, account_status, role_id")
    .eq("id", createdUserId)
    .single();

  check(!profileError && Boolean(profile), "profile row exists in public.app_user");
  check(profile?.account_status === "pending", "profile.account_status === 'pending'");
  check(Boolean(profile?.role_id), "profile was assigned the standard user role");

  // An anonymous caller has no INSERT/UPDATE policy on app_user.
  await anon
    .from("app_user")
    .update({ account_status: "active" })
    .eq("id", createdUserId);

  const { data: afterAttempt } = await admin
    .from("app_user")
    .select("account_status")
    .eq("id", createdUserId)
    .single();

  check(
    afterAttempt?.account_status === "pending",
    "status remains pending after unauthorized update attempt",
  );

  console.log("\nAll S1-DEV-02 registration checks passed.");
}

try {
  await run();
} catch (error) {
  console.error(`\nFAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  if (createdUserId) {
    await admin.from("app_user").delete().eq("id", createdUserId);
    const { error: deleteError } = await admin.auth.admin.deleteUser(createdUserId);
    if (deleteError) {
      console.warn(`Cleanup warning: could not delete auth user: ${deleteError.message}`);
    } else {
      console.log("Cleaned up verification user.");
    }
  }
}
