import ManagementWorkspace from "../ManagementWorkspace";
import { managementSections, type ManagementSection } from "@/lib/management";

export default async function ManagementPage({ params, searchParams }: { params: Promise<{ section?: string[] }>; searchParams: Promise<{ preview?: string }> }) {
  const path = (await params).section?.[0] ?? "dashboards";
  const section = Object.hasOwn(managementSections, path) ? path as ManagementSection : "dashboards";
  return <ManagementWorkspace key={section} section={section} initialPreview={(await searchParams).preview} />;
}
