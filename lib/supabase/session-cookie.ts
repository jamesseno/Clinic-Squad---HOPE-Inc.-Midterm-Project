import type { CookieOptions } from "@supabase/ssr";

export function sessionCookieOptions(options?: CookieOptions): CookieOptions {
  return {
    ...options,
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
  };
}
