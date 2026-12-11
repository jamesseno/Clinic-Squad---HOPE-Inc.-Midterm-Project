import "server-only";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";

export async function consumeLoginAttempt(admin: SupabaseClient, request: Request, email: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Missing login rate limit signing key.");
  const forwarded = process.env.VERCEL === "1"
    ? request.headers.get("x-vercel-forwarded-for")?.trim()
    : null;
  const address = forwarded && isIP(forwarded) ? forwarded : "unknown";
  const hash = (scope: string, value: string) => createHmac("sha256", secret)
    .update(`login-limit:${scope}:${value}`).digest("hex");

  return admin.rpc("consume_login_attempt", {
    p_address: hash("address", address),
    p_account: hash("account", email),
  });
}
