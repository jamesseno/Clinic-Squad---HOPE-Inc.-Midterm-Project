import { NextResponse } from "next/server";
import {
  getSprint2ApiContext,
  hasRight,
  mapBusinessDatabaseError,
  type Sprint2ApiContext,
} from "@/lib/sprint2-api";
import { validateSaleHeaderInput } from "@/lib/sprint2-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" } as const;

interface SalesListRow {
  transno: string;
  salesdate: string | null;
  custno: string | null;
  empno: string | null;
  transaction_total: number | null;
  is_deleted?: boolean;
  stamp?: string | null;
}

interface CustomerOption {
  custno: string;
  custname: string | null;
}

interface EmployeeOption {
  empno: string;
  firstname: string | null;
  lastname: string | null;
}

const salesPageSize = 50;
const optionPageLimit = salesPageSize + 1;
const maximumOptionOffset = 10_000;

function fail(error: string, status: number, fieldErrors?: Record<string, string>) {
  return NextResponse.json(fieldErrors ? { error, fieldErrors } : { error }, {
    status,
    headers: noStore,
  });
}

function permissions(context: Sprint2ApiContext) {
  const editHeader = hasRight(context, "edit_sale");
  const manager = ["admin", "superadmin"].includes(context.access.roleCode);
  const canManageLifecycle = manager
    && hasRight(context, "delete_sale")
    && hasRight(context, "view_sale_detail");
  return {
    add: hasRight(context, "add_sale"),
    ...(editHeader ? { editHeader } : {}),
    ...(manager && !editHeader ? { editHeaderNeedsGrant: true } : {}),
    canOpenDetail:
      hasRight(context, "view_sale_detail")
      || editHeader
      || hasRight(context, "add_sale_detail")
      || hasRight(context, "edit_sale_detail")
      || hasRight(context, "delete_sale_detail")
      || hasRight(context, "view_payment")
      || hasRight(context, "add_payment"),
    canManageLifecycle,
  };
}

function mapError(error: { code?: string; message?: string }, operation: string) {
  const mapped = mapBusinessDatabaseError(error, operation);
  return { error: mapped.error, status: mapped.status };
}

function parseOffset(value: string | null, maximum = Number.MAX_SAFE_INTEGER - salesPageSize) {
  if (value === null) return 0;
  if (!/^(0|[1-9]\d*)$/.test(value)) return null;
  const offset = Number(value);
  return Number.isSafeInteger(offset) && offset <= maximum ? offset : null;
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

async function getHeaderOptions(context: Sprint2ApiContext, searchParams: URLSearchParams) {
  if (!hasRight(context, "add_sale") && !hasRight(context, "edit_sale")) {
    return fail("You cannot load Sales options.", 403);
  }

  const customerSearch = (searchParams.get("customerSearch") ?? "").trim();
  const employeeSearch = (searchParams.get("employeeSearch") ?? "").trim();
  if (customerSearch.length > 100 || employeeSearch.length > 100) {
    return fail("Search text is too long.", 400);
  }

  const customerOffset = parseOffset(searchParams.get("customerOffset"), maximumOptionOffset);
  const employeeOffset = parseOffset(searchParams.get("employeeOffset"), maximumOptionOffset);
  if (customerOffset === null || employeeOffset === null) {
    return fail("Option offsets must be non-negative integers no greater than 10000.", 400);
  }

  const salesDate = (searchParams.get("salesDate") ?? "").trim();
  if (salesDate && !isIsoDate(salesDate)) return fail("Enter a valid sale date.", 400);

  const [customers, employees] = await Promise.all([
    context.session.rpc("sales_customer_options", {
      p_search: customerSearch || null,
      p_limit: optionPageLimit,
      p_offset: customerOffset,
    }),
    salesDate
      ? context.session.rpc("sales_employee_options", {
          p_sales_date: salesDate,
          p_search: employeeSearch || null,
          p_limit: optionPageLimit,
          p_offset: employeeOffset,
        })
      : Promise.resolve({ data: [], error: null }),
  ]);

  const optionError = customers.error ?? employees.error;
  if (optionError) {
    const mapped = mapError(optionError, "sale header options");
    return fail(mapped.error, mapped.status);
  }

  const customerRows = (customers.data ?? []) as CustomerOption[];
  const employeeRows = (employees.data ?? []) as EmployeeOption[];
  return NextResponse.json(
    {
      customers: customerRows.slice(0, salesPageSize),
      employees: employeeRows.slice(0, salesPageSize),
      customerHasMore: customerRows.length > salesPageSize,
      employeeHasMore: employeeRows.length > salesPageSize,
    },
    { headers: noStore },
  );
}

export async function GET(request: Request) {
  const context = await getSprint2ApiContext("orders");
  if (!context.ok) return fail(context.error, context.status);

  const url = new URL(request.url);
  const mode = url.searchParams.get("mode");
  if (mode === "header") return getHeaderOptions(context, url.searchParams);
  if (mode !== null) return fail("Unsupported sales query.", 400);

  const includeDeletedParam = url.searchParams.get("includeDeleted");
  if (includeDeletedParam !== null && !["true", "false"].includes(includeDeletedParam)) {
    return fail("Use true or false for includeDeleted.", 400);
  }
  const includeDeleted = includeDeletedParam === "true";

  const canView = hasRight(context, "view_sale_detail");
  const salePermissions = permissions(context);
  if (includeDeleted && !salePermissions.canManageLifecycle) {
    return fail("You cannot view inactive sales.", 403);
  }
  if (!canView) {
    if (salePermissions.add || salePermissions.canOpenDetail) {
      return NextResponse.json(
        {
          sales: [],
          permissions: salePermissions,
          canViewList: false,
          hasMore: false,
          nextOffset: null,
        },
        { headers: noStore },
      );
    }
    return fail("You do not have Sale Detail access.", 403);
  }

  const search = (url.searchParams.get("q") ?? "").trim();
  if (search.length > 100) return fail("Search text is too long.", 400);
  const offset = parseOffset(url.searchParams.get("offset"), maximumOptionOffset);
  if (offset === null) return fail("Sales offset must be a non-negative integer no greater than 10000.", 400);

  const listResult = salePermissions.canManageLifecycle
    ? await context.session.rpc("sales_admin_list_page", {
        p_search: search || null,
        p_limit: optionPageLimit,
        p_offset: offset,
        p_include_deleted: includeDeleted,
      })
    : await context.session.rpc("sales_list_page", {
        p_search: search || null,
        p_limit: optionPageLimit,
        p_offset: offset,
      });
  const { data, error } = listResult;
  if (error) {
    if (error.code === "42501" && (context.access.roleCode === "admin" || context.access.roleCode === "superadmin")) {
      console.error("Sales list database access denied for manager:", error.message);
      return fail("The database denied the Sales list. Check the Supabase Sales permissions migration.", 503);
    }
    const mapped = mapError(error, "sales list");
    return fail(mapped.error, mapped.status);
  }

  const fetchedRows = (data ?? []) as SalesListRow[];
  const hasMore = fetchedRows.length > salesPageSize;
  const rows = fetchedRows.slice(0, salesPageSize);

  return NextResponse.json(
    {
      sales: rows,
      permissions: salePermissions,
      canViewList: true,
      hasMore,
      nextOffset: hasMore ? offset + salesPageSize : null,
    },
    { headers: noStore },
  );
}

export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("Request body must be valid JSON.", 400);
  }

  const context = await getSprint2ApiContext("orders");
  if (!context.ok) return fail(context.error, context.status);
  if (!hasRight(context, "add_sale")) return fail("You cannot create sales.", 403);

  const validation = validateSaleHeaderInput(payload);
  if (!validation.ok) return fail(validation.error, 400, validation.fieldErrors);

  const { custno, empno, salesdate } = validation.value;
  const { data, error } = await context.session.rpc("create_sale", {
    p_salesdate: salesdate,
    p_custno: custno,
    p_empno: empno,
  });

  if (error) {
    if (error.code === "23503") {
      return fail("The selected customer or employee is no longer eligible.", 400);
    }
    if (error.code === "22023") {
      return fail("The submitted values do not meet the data requirements.", 400);
    }
    if (error.code === "2200H") {
      return fail("Sales transaction number space is exhausted.", 503);
    }
    const mapped = mapError(error, "sale creation");
    return fail(mapped.error, mapped.status);
  }
  const transno = (data as { transno?: string }[] | null)?.[0]?.transno;
  if (!transno) return fail("The database did not return a transaction number.", 503);

  return NextResponse.json(
    {
      sale: { transno },
      permissions: {
        canOpenDetail: permissions(context).canOpenDetail,
      },
    },
    { status: 201, headers: noStore },
  );
}
