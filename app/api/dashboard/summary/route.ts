import { NextResponse } from "next/server";
import { getSprint2ApiContext, hasRight, isManager } from "@/lib/sprint2-api";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const context = await getSprint2ApiContext("dashboards");
  if (!context.ok) return NextResponse.json({ error:context.error }, { status:context.status,headers });
  if (!isManager(context.access) && !hasRight(context,"view_dashboard") && !hasRight(context,"edit_dashboard")) {
    return NextResponse.json({error:"Overview dashboard permission is required."},{status:403,headers});
  }
  const { data, error } = await context.session.rpc("workspace_dashboard_summary");
  if (!error) return NextResponse.json(data, { headers });

  if (error.code === "42501") {
    return NextResponse.json({ error: "An active workspace account is required." }, { status: 403, headers });
  }
  console.error("Overview summary failed:", error.code, error.message);
  return NextResponse.json({ error: "Business summary unavailable." }, { status: 503, headers });
}
