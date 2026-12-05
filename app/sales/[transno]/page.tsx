import ModuleWorkspace from "@/components/ModuleWorkspace";
import SalesDetailClient from "./SalesDetailClient";

export default async function SalesDetailPage({
  params,
}: {
  params: Promise<{ transno: string }>;
}) {
  const { transno } = await params;
  return (
    <ModuleWorkspace section="Sales">
      <SalesDetailClient transno={transno} />
    </ModuleWorkspace>
  );
}
