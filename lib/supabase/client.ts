"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "./config";

let invitationClient: SupabaseClient | undefined;

/** Supabase invite links use a URL fragment. Keep their session in memory until setup finishes. */
export function createSupabaseBrowserClient(): SupabaseClient {
  if (invitationClient) return invitationClient;

  const storage = new Map<string, string>();
  const { url, key } = getSupabaseConfig();
  invitationClient = createClient(url, key, {
    auth: {
      flowType: "implicit",
      detectSessionInUrl: true,
      autoRefreshToken: false,
      persistSession: true,
      storageKey: "hope-invitation",
      storage: {
        getItem: name => storage.get(name) ?? null,
        setItem: (name, value) => { storage.set(name, value); },
        removeItem: name => { storage.delete(name); },
      },
    },
  });
  return invitationClient;
}
