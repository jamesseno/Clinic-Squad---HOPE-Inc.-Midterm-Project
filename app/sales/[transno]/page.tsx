import ModuleWorkspace from "@/components/ModuleWorkspace";
import SalesDetailClient from "./SalesDetailClient";

export default async function SalesDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ transno: string }>;
  searchParams: Promise<{ edit?: string | string[] }>;
}) {
  const [{ transno }, { edit }] = await Promise.all([params, searchParams]);
  const openHeaderEditor = edit === "header";
  return (
    <ModuleWorkspace section="Sales">
      <SalesDetailClient key={`${transno}:${openHeaderEditor}`} transno={transno} openHeaderEditor={openHeaderEditor} />
    </ModuleWorkspace>
  );
}
