import { setSaleDeleted } from "@/lib/sales-lifecycle-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ transno: string }> },
) {
  const { transno } = await context.params;
  return setSaleDeleted(transno, true);
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ transno: string }> },
) {
  const { transno } = await context.params;
  return setSaleDeleted(transno, false);
}
