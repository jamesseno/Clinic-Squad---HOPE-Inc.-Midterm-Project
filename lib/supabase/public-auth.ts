import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

/** Email verification uses Supabase Auth without creating an app session. */
export function createPublicAuthClient() {
  const { url, key } = getSupabaseConfig();
  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
