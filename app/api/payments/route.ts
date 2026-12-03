import { NextResponse } from "next/server";
import {
  getSprint2ApiContext,
  hasRight,
  mapBusinessDatabaseError,
} from "@/lib/sprint2-api";
import { validatePaymentInput } from "@/lib/sprint2-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("Request body must be valid JSON.", 400);
  }

  const context = await getSprint2ApiContext();
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_payment")) {
    return fail("You cannot record payments.", 403);
  }

  const validation = validatePaymentInput(payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { orno, paydate, amount, transno } = validation.value;
  const { data, error } = await context.session.rpc("create_payment", {
    p_orno: orno,
    p_paydate: paydate,
    p_amount: amount,
    p_transno: transno,
  });

  if (error) {
    if (error.code === "23505") {
      return fail("An official receipt with that number already exists.", 409);
    }
    if (error.code === "23503") {
      return fail("The selected sale is not active or does not exist.", 404);
    }
    if (error.code === "23514") {
      return fail("Payment exceeds the current sale balance.", 409);
    }
    if (error.code === "22023") {
      return fail("Payment cannot be recorded because the sale balance is incomplete.", 409);
    }

    const mapped = mapBusinessDatabaseError(error, "payment creation");
    return fail(mapped.error, mapped.status);
  }

  const payment = (data as {
    orno?: string | null;
    paydate?: string | null;
    amount?: string | null;
    transno?: string | null;
    payments_total?: string | null;
    balance?: string | null;
  }[] | null)?.[0];
  if (!payment) return fail("The database did not confirm the payment.", 503);
  if (!hasRight(context, "view_payment")) {
    return NextResponse.json({ recorded: true }, { status: 201, headers: noStore });
  }
  if (
    !payment.orno
    || !payment.paydate
    || !payment.amount
    || !payment.transno
    || payment.payments_total === null
    || payment.payments_total === undefined
    || payment.balance === null
    || payment.balance === undefined
  ) {
    return NextResponse.json({ recorded: true }, { status: 201, headers: noStore });
  }

  const createdPayment = {
    orno: payment.orno,
    paydate: payment.paydate,
    amount: payment.amount,
    transno: payment.transno,
    payments_total: payment.payments_total,
    balance: payment.balance,
  };

  return NextResponse.json(
    { payment: createdPayment },
    { status: 201, headers: noStore },
  );
}
