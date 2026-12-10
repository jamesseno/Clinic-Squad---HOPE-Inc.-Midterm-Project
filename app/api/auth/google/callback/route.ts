import { googleAuthEnabled } from "@/lib/google-auth-config";
import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { getAppOrigin } from "@/lib/app-origin";
import { requiresPasswordSetup } from "@/lib/auth-access";
import { createGoogleAuthClient, decodeGoogleFlow, googleFlowCookie, resolveGoogleAccount } from "@/lib/google-auth";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  let origin: string;
  try {
    origin = getAppOrigin();
  } catch {
    return new Response("Google authentication is not configured.", { status: 503 });
  }

  const cookie = googleFlowCookie(origin);
  const cookieStore = await cookies();
  function redirect(destination: string) {
    cookieStore.set(cookie.name, "", { ...cookie.options, maxAge: 0, expires: new Date(0) });
    const response = NextResponse.redirect(new URL(destination, origin));
    response.headers.set("Cache-Control", "no-store");
    return response;
  }

  function feedback(status: string) {
    return redirect(`/?google=${status}#workspace-access`);
  }

  try {
    if (!googleAuthEnabled) return feedback("failed");
    const flow = decodeGoogleFlow(request.cookies.get(cookie.name)?.value);
    if (!flow) return feedback("expired");

    const params = request.nextUrl.searchParams;
    if (params.get("error") === "access_denied") return feedback("cancelled");
    const code = params.get("code");
    if (!code) return feedback("failed");

    const { client } = createGoogleAuthClient(flow.storage);
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    if (error || !data.session || !data.user) return feedback("failed");

    let signedIn = false;
    try {
      const outcome = await resolveGoogleAccount(data.user, flow.mode);
      if (outcome !== "active") return feedback(outcome);

      const appClient = await createClient();
      const { error: sessionError } = await appClient.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (sessionError) return feedback("failed");

      signedIn = true;
      return redirect(requiresPasswordSetup(data.user.user_metadata) ? "/set-password" : "/dashboard");
    } finally {
      if (!signedIn) await client.auth.signOut({ scope: "local" }).catch(() => undefined);
    }
  } catch {
    return feedback("failed");
  }
}
