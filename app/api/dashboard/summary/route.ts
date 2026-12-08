import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const session = await createClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401, headers });

  const { data, error } = await session.rpc("workspace_dashboard_summary");
  if (!error) return NextResponse.json(data, { headers });

  if (error.code === "42501") {
    return NextResponse.json({ error: "An active workspace account is required." }, { status: 403, headers });
  }
  console.error("Overview summary failed:", error.code, error.message);
  return NextResponse.json({ error: "Business summary unavailable." }, { status: 503, headers });
}
