import { NextResponse } from "next/server";
import {
  getSprint2ApiContext,
  hasRight,
  mapBusinessDatabaseError,
} from "@/lib/sprint2-api";

const noStore = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: noStore });
}

export async function setSaleDeleted(rawTransno: string, isDeleted: boolean) {
  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (
    !["admin", "superadmin"].includes(context.access.roleCode)
    || !hasRight(context, "delete_sale")
  ) {
    return fail("You cannot change this Sale's status.", 403);
  }

  const transno = rawTransno.trim().toUpperCase();
  if (!/^[A-Z0-9_-]{1,8}$/.test(transno)) {
    return fail("Enter a valid transaction number.", 400);
  }

  const { data, error } = await context.session.rpc("set_sale_deleted", {
    p_transno: transno,
    p_is_deleted: isDeleted,
  });

  if (error) {
    if (error.code === "23503") return fail("The selected Sale does not exist.", 404);
    if (error.code === "P0001") {
      return fail("Active Sale Detail or Payment rows prevent deletion.", 409);
    }
    if (error.code === "P0002") return fail("The Sale is already in that state.", 409);
    if (error.code === "23514") {
      return fail("Restore the Customer and Employee before restoring this Sale.", 409);
    }
    if (error.code === "22023") return fail("The Sale status could not be changed.", 400);
    const mapped = mapBusinessDatabaseError(error, "Sale status change");
    return fail(mapped.error, mapped.status);
  }

  const sale = (data as {
    transno?: string;
    is_deleted?: boolean;
    stamp?: string | null;
  }[] | null)?.[0];
  if (!sale?.transno || sale.is_deleted === undefined) {
    return fail("The database did not confirm the Sale status.", 503);
  }

  return NextResponse.json({
    sale: {
      transno: sale.transno,
      is_deleted: sale.is_deleted,
      status: sale.is_deleted ? "Inactive" : "Active",
      stamp: sale.stamp,
    },
  }, { headers: noStore });
}
