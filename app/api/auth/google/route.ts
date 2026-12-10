import { googleAuthEnabled } from "@/lib/google-auth-config";
import { NextResponse } from "next/server";
import { getAppOrigin } from "@/lib/app-origin";
import { createGoogleAuthClient, encodeGoogleFlow, googleAuthCallback, googleFlowCookie } from "@/lib/google-auth";

const headers = { "Cache-Control": "no-store" };

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

export async function POST(request: Request) {
  if (!googleAuthEnabled) {
    return fail("Google authentication is currently unavailable.", 503);
  }

  let payload: { mode?: unknown; terms?: unknown } | null;
  try {
    payload = await request.json();
  } catch {
    return fail("Invalid Google authentication request.", 400);
  }
  const mode = payload?.mode;
  if (mode !== "login" && mode !== "signup") return fail("Invalid Google authentication request.", 400);
  if (mode === "signup" && payload?.terms !== true) {
    return fail("Agree to the Terms and Privacy Policy to sign up with Google.", 400);
  }

  try {
    const origin = getAppOrigin();
    if (request.headers.get("origin") !== origin) return fail("Start Google authentication from the app.", 403);

    const { client, storage } = createGoogleAuthClient();
    const { data, error } = await client.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: new URL(googleAuthCallback, origin).toString(),
        queryParams: { prompt: "select_account" },
        skipBrowserRedirect: true,
      },
    });
    if (error || !data.url) return fail("Could not start Google authentication. Try again.", 503);

    const cookie = googleFlowCookie(origin);
    const response = NextResponse.json({ url: data.url }, { headers });
    response.cookies.set(cookie.name, encodeGoogleFlow(mode, Object.fromEntries(storage)), cookie.options);
    return response;
  } catch {
    return fail("Could not start Google authentication. Try again.", 503);
  }
}
