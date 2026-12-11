import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

export function validateMutationRequest(request: NextRequest) {
  if (safeMethods.has(request.method)) return null;
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  // Next can normalize its internal URL to localhost. The incoming Host
  // retains the browser-visible port and hostname, including preview hosts.
  const host = request.headers.get("host") ?? request.nextUrl.host;
  const protocol = process.env.VERCEL === "1" && request.headers.get("x-forwarded-proto") === "https"
    ? "https:" : request.nextUrl.protocol;
  const expectedOrigin = `${protocol}//${host}`;
  if ((site && site !== "same-origin") || (origin !== null && origin !== expectedOrigin)) {
    return { status: 403, error: "Request origin is not allowed." };
  }
  const contentType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const hasBody = Number(request.headers.get("content-length")) > 0 || request.headers.has("transfer-encoding");
  if ((contentType || hasBody) && contentType !== "application/json") {
    return { status: 415, error: "This endpoint accepts JSON only." };
  }
  return null;
}

export function documentSecurityPolicy(supabaseUrl: string, secure: boolean) {
  const supabase = new URL(supabaseUrl);
  const nonce = randomBytes(18).toString("base64");
  const development = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${supabase.origin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(secure ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
