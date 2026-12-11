import { redirect } from "next/navigation";
import ManagementWorkspace from "../ManagementWorkspace";
import { managementSections, type ManagementSection } from "@/lib/management";

export default async function ManagementPage({ params, searchParams }: { params: Promise<{ section?: string[] }>; searchParams: Promise<{ view?: string }> }) {
  const path = (await params).section?.[0] ?? "dashboards";
  if (path === "pricing") redirect("/management/catalog?view=pricing");
  const view = path === "catalog" ? (await searchParams).view : undefined;
  const isPricing = view === "pricing";
  const catalogStatus = view === "deleted" ? "deleted" : view === "archived" ? "archived-only" : "active";
  const section = isPricing ? "pricing" : Object.hasOwn(managementSections, path) ? path as ManagementSection : "dashboards";
  return <ManagementWorkspace key={`${section}:${catalogStatus}`} section={section} catalogStatus={catalogStatus} />;
}
