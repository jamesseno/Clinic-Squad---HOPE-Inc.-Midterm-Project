import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getAppOrigin } from "./lib/app-origin";
import { documentSecurityPolicy, validateMutationRequest } from "./lib/request-security";
import { getSupabaseConfig } from "./lib/supabase/config";
import { sessionCookieOptions } from "./lib/supabase/session-cookie";

function requiredRole(pathname: string) {
  if (/^\/(audit|settings|management\/(audit|settings))(\/|$)/.test(pathname)) return "superadmin";
  if (/^\/(users|management\/users)(\/|$)/.test(pathname)) return "manager";
  return null;
}

const workspacePage = /^\/(dashboard|operations|management|customers|products|employees|jobs|departments|sales|reports|users|audit|settings)(\/|$)/;

function canonicalSignInOrigin(host: string) {
  try {
    const origin = new URL(getAppOrigin());
    return origin.protocol === "https:" && origin.host !== host.toLowerCase() ? origin : null;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const { pathname, protocol } = request.nextUrl;
  const production = process.env.NODE_ENV === "production";
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
  if (process.env.VERCEL_ENV === "production" && !local && pathname === "/" &&
      (request.method === "GET" || request.method === "HEAD")) {
    const canonical = canonicalSignInOrigin(host);
    if (canonical) {
      return NextResponse.redirect(canonical, { status: 307, headers: { "Cache-Control": "no-store" } });
    }
  }
  const forwardedHttps = process.env.VERCEL === "1" && request.headers.get("x-forwarded-proto") === "https";
  if (production && !local && protocol === "http:" && !forwardedHttps) {
    if (!/^[a-z0-9.-]+(?::\d+)?$/i.test(host)) return new NextResponse(null, { status: 400 });
    const secure = new URL(`https://${host.replace(/:80$/, "")}`);
    secure.pathname = pathname;
    secure.search = request.nextUrl.search;
    return NextResponse.redirect(secure, 308);
  }
  if (production && pathname === "/register-evidence") return new NextResponse(null, { status: 404 });

  const isApi = pathname.startsWith("/api/");
  if (isApi) {
    const rejected = validateMutationRequest(request);
    if (rejected) {
      return NextResponse.json({ error: rejected.error }, {
        status: rejected.status, headers: { "Cache-Control": "no-store" },
      });
    }
  }

  const { url, key } = getSupabaseConfig();
  const contentSecurityPolicy = isApi ? null : documentSecurityPolicy(url, production && !local);
  const requestHeaders = new Headers(request.headers);
  if (contentSecurityPolicy) requestHeaders.set("Content-Security-Policy", contentSecurityPolicy);
  const changedCookies = new Map<string, { value: string; options?: CookieOptions }>();
  function finish(response: NextResponse) {
    if (contentSecurityPolicy) response.headers.set("Content-Security-Policy", contentSecurityPolicy);
    if (changedCookies.size) {
      response.headers.set("Cache-Control", "private, no-store");
      for (const [name, { value, options }] of changedCookies) {
        response.cookies.set(name, value, sessionCookieOptions(options));
      }
    }
    return response;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value, options } of cookiesToSet) {
          request.cookies.set(name, value);
          changedCookies.set(name, { value, options });
        }
        requestHeaders.set("cookie", request.cookies.toString());
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const userId = error ? null : (data?.claims?.sub ?? null);
  const restrictedPage = isApi ? null : requiredRole(pathname);

  if (!isApi && !userId && workspacePage.test(pathname)) {
    return finish(NextResponse.redirect(new URL("/", request.url)));
  }
  if (userId) {
    const { data: profile, error: profileError } = await supabase
      .from("app_user").select("account_status,is_blocked,role_id").eq("id", userId).maybeSingle();

    if (profileError || !profile || profile.account_status !== "active" || profile.is_blocked) {
      await supabase.auth.signOut({ scope: "local" });
      if (isApi) {
        return finish(NextResponse.json({ error: "This account does not have active access." }, { status: 403 }));
      }
      return finish(NextResponse.redirect(new URL("/?auth=session_invalid", request.url)));
    }
    if (restrictedPage) {
      const { data: role } = await supabase.from("app_role").select("role_code").eq("role_id", profile.role_id).maybeSingle();
      if (role?.role_code !== "superadmin" && (restrictedPage === "superadmin" || role?.role_code !== "admin")) {
        return finish(NextResponse.redirect(new URL("/dashboard", request.url)));
      }
    }
  }
  return finish(NextResponse.next({ request: { headers: requestHeaders } }));
}

export const config = {
  matcher: [
    "/api/:path*",
    "/management/:path*",
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
