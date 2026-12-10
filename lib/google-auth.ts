import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient, type User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { getSupabaseConfig } from "@/lib/supabase/config";

export type GoogleAuthMode = "login" | "signup";

interface GoogleAuthFlow {
  mode: GoogleAuthMode;
  expires: number;
  storage: Record<string, string>;
}

const lifetimeSeconds = 600;
export const googleAuthCallback = "/api/auth/google/callback";

export function googleFlowCookie(origin: string) {
  const secure = origin.startsWith("https://");
  return {
    name: secure ? "__Host-hope-google-auth" : "hope-google-auth",
    options: { httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: lifetimeSeconds },
  };
}

function signFlow(encoded: string) {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("Google authentication is not configured.");
  return createHmac("sha256", key).update(`hope-google-oauth:${encoded}`).digest();
}

export function encodeGoogleFlow(mode: GoogleAuthMode, storage: Record<string, string>) {
  const flow: GoogleAuthFlow = { mode, storage, expires: Date.now() + lifetimeSeconds * 1000 };
  const encoded = Buffer.from(JSON.stringify(flow)).toString("base64url");
  return `${encoded}.${signFlow(encoded).toString("base64url")}`;
}

export function decodeGoogleFlow(value: string | undefined): GoogleAuthFlow | null {
  if (!value) return null;
  const [encoded, signature, extra] = value.split(".");
  if (!encoded || !signature || extra !== undefined) return null;
  const provided = Buffer.from(signature, "base64url");
  const expected = signFlow(encoded);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;

  // Only flows issued by this server reach the decoder.
  const flow = JSON.parse(Buffer.from(encoded, "base64url").toString()) as GoogleAuthFlow;
  return flow.expires > Date.now() ? flow : null;
}

export function createGoogleAuthClient(entries: Record<string, string> = {}) {
  const storage = new Map(Object.entries(entries));
  const { url, key } = getSupabaseConfig();
  const client = createClient(url, key, {
    auth: {
      flowType: "pkce",
      storageKey: "hope-google-oauth",
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: (name) => storage.get(name) ?? null,
        setItem: (name, value) => { storage.set(name, value); },
        removeItem: (name) => { storage.delete(name); },
      },
    },
  });
  return { client, storage };
}

function googleName(identity: Record<string, unknown>, email: string) {
  const fullName = typeof identity.full_name === "string" ? identity.full_name : identity.name;
  const parts = typeof fullName === "string" ? fullName.trim().split(/\s+/) : [];
  const givenName = typeof identity.given_name === "string" ? identity.given_name.trim() : "";
  const familyName = typeof identity.family_name === "string" ? identity.family_name.trim() : "";
  return {
    first_name: (givenName || parts[0] || email.split("@")[0]).slice(0, 100),
    last_name: (familyName || parts.slice(1).join(" ") || "—").slice(0, 100),
  };
}

export async function resolveGoogleAccount(user: User, mode: GoogleAuthMode) {
  const email = user.email?.trim().toLowerCase();
  const identity = user.identities?.find(({ provider, identity_data }) =>
    provider === "google" &&
    identity_data?.email_verified === true &&
    typeof identity_data.email === "string" &&
    identity_data.email.toLowerCase() === email
  )?.identity_data;
  if (!email || !user.email_confirmed_at || !identity) return "unverified";

  const admin = createAdminClient();
  const { data: profile, error: profileError } = await admin.from("app_user")
    .select("email, account_status, is_blocked")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) throw profileError;

  if (profile) {
    if (profile.email.toLowerCase() !== email) return "failed";
    if (profile.is_blocked) return "blocked";
    return profile.account_status === "active" ? "active" : "pending";
  }
  if (mode === "login") return "missing";

  const { data: role, error: roleError } = await admin.from("app_role")
    .select("role_id")
    .eq("role_code", "user")
    .single();
  if (roleError || !role) throw roleError ?? new Error("Standard user role is unavailable.");

  const { error: insertError } = await admin.from("app_user").upsert({
    id: user.id,
    email,
    ...googleName(identity, email),
    role_id: role.role_id,
    account_status: "pending",
    is_blocked: false,
  }, { onConflict: "id", ignoreDuplicates: true });
  if (insertError) throw insertError;
  return "pending";
}
