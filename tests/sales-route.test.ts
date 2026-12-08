import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

interface QueryResult {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
}

interface QueryCall {
  table: string;
  method: string;
  args: unknown[];
}

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() {
  return globalThis.__salesApiContext;
}
export function hasRight(context, right) {
  return context.access.rights.has(right);
}
export function mapBusinessDatabaseError(error) {
  return error.code === "42501"
    ? { status: 403, error: "You do not have permission to perform this action." }
    : { status: 500, error: "The record could not be saved." };
}
`)}`;
const validationModuleUrl = new URL("../lib/sprint2-validation.ts", import.meta.url).href;
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "@/lib/sprint2-validation") return { url: validationModuleUrl, shortCircuit: true };
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { GET, POST } = await import(new URL("../app/api/sales/route.ts", import.meta.url).href) as {
  GET(request: Request): Promise<Response>;
  POST(request: Request): Promise<Response>;
};

function makeQuery(table: string, result: QueryResult, calls: QueryCall[]) {
  const query = new Proxy({}, {
    get(_target, property) {
      if (property === "then") {
        return (onFulfilled: (value: QueryResult) => unknown, onRejected: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(onFulfilled, onRejected);
      }
      return (...args: unknown[]) => {
        calls.push({ table, method: String(property), args });
        return query;
      };
    },
  });
  return query;
}

function makeContext(
  rights: string[],
  rpcResults: Record<string, QueryResult> = {},
  tableResults: Record<string, QueryResult> = {},
  roleCode: "superadmin" | "admin" | "user" = "user",
) {
  const calls = {
    rpc: [] as Array<{ name: string; params: unknown }>,
    from: [] as string[],
    query: [] as QueryCall[],
  };
  const context = {
    ok: true,
    access: { rights: new Set(rights), roleCode },
    session: {
      rpc: async (name: string, params: unknown) => {
        calls.rpc.push({ name, params });
        return rpcResults[name] ?? { data: [], error: null };
      },
      from: (table: string) => {
        calls.from.push(table);
        return makeQuery(table, tableResults[table] ?? { data: [], error: null }, calls.query);
      },
    },
  };
  return { context, calls };
}

function setApiContext(context: unknown) {
  (globalThis as typeof globalThis & { __salesApiContext?: unknown }).__salesApiContext = context;
}

function postRequest(payload: unknown) {
  return new Request("http://localhost/api/sales", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function rows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    transno: `TR${String(index + 1).padStart(4, "0")}`,
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00001",
  }));
}

test("header options use only the gated RPCs and expose one extra row as hasMore", async () => {
  const customerRows = Array.from({ length: 51 }, (_, index) => ({
    custno: `C${String(index + 1).padStart(4, "0")}`,
    custname: `Customer ${index + 1}`,
  }));
  const employeeRows = Array.from({ length: 51 }, (_, index) => ({
    empno: String(index + 1).padStart(5, "0"),
    firstname: `Employee ${index + 1}`,
    lastname: "Example",
  }));
  const { context, calls } = makeContext(["add_sale"], {
    sales_customer_options: { data: customerRows, error: null },
    sales_employee_options: { data: employeeRows, error: null },
  });
  setApiContext(context);

  const response = await GET(new Request(
    "http://localhost/api/sales?mode=header&customerSearch=alpha&customerOffset=50&employeeSearch=lee&employeeOffset=100&salesDate=2026-12-01",
  ));
  const body = await response.json() as {
    customers: unknown[];
    employees: unknown[];
    customerHasMore: boolean;
    employeeHasMore: boolean;
  };

  assert.equal(response.status, 200);
  assert.equal(body.customers.length, 50);
  assert.equal(body.employees.length, 50);
  assert.equal(body.customerHasMore, true);
  assert.equal(body.employeeHasMore, true);
  assert.deepEqual(calls.from, []);
  assert.deepEqual(calls.rpc, [
    {
      name: "sales_customer_options",
      params: { p_search: "alpha", p_limit: 51, p_offset: 50 },
    },
    {
      name: "sales_employee_options",
      params: { p_sales_date: "2026-12-01", p_search: "lee", p_limit: 51, p_offset: 100 },
    },
  ]);
});

test("employee options wait for a valid Sales Date and require add_sale", async () => {
  const { context, calls } = makeContext(["add_sale"]);
  setApiContext(context);

  const invalidDate = await GET(new Request(
    "http://localhost/api/sales?mode=header&salesDate=2026-02-30",
  ));
  assert.equal(invalidDate.status, 400);
  assert.deepEqual(calls.rpc, []);

  const withoutDate = await GET(new Request("http://localhost/api/sales?mode=header"));
  const body = await withoutDate.json() as { employees: unknown[]; employeeHasMore: boolean };
  assert.equal(withoutDate.status, 200);
  assert.deepEqual(body.employees, []);
  assert.equal(body.employeeHasMore, false);
  assert.deepEqual(calls.rpc.map(({ name }) => name), ["sales_customer_options"]);

  const deniedSetup = makeContext([]);
  setApiContext(deniedSetup.context);
  const denied = await GET(new Request("http://localhost/api/sales?mode=header"));
  assert.equal(denied.status, 403);
  assert.deepEqual(deniedSetup.calls.rpc, []);
});

test("sales search uses the narrow RPC before a stable 50-row page", async () => {
  const saleRows = rows(51).map((sale) => ({
    ...sale,
    transaction_total: 10,
  }));
  const { context, calls } = makeContext(
    ["add_sale", "view_sale_detail"],
    {
      sales_list_page: { data: saleRows, error: null },
    },
  );
  setApiContext(context);

  const response = await GET(new Request("http://localhost/api/sales?q=2026-12&offset=50"));
  const body = await response.json() as {
    sales: unknown[];
    canViewList: boolean;
    hasMore: boolean;
    nextOffset: number | null;
  };

  assert.equal(response.status, 200);
  assert.equal(body.sales.length, 50);
  assert.equal(body.canViewList, true);
  assert.equal(body.hasMore, true);
  assert.equal(body.nextOffset, 100);
  assert.deepEqual(calls.from, []);
  assert.deepEqual(calls.rpc, [{
    name: "sales_list_page",
    params: { p_search: "2026-12", p_limit: 51, p_offset: 50 },
  }]);
  assert.equal((body.sales[0] as { transaction_total: number }).transaction_total, 10);
});

test("sale-only users get an empty list and cannot request inactive sales", async () => {
  const denied = makeContext([]);
  setApiContext(denied.context);
  const noRights = await GET(new Request("http://localhost/api/sales"));
  assert.equal(noRights.status, 403);
  assert.deepEqual(denied.calls.rpc, []);
  assert.deepEqual(denied.calls.from, []);

  const creator = makeContext(["add_sale", "delete_sale"]);
  setApiContext(creator.context);
  const hiddenList = await GET(new Request("http://localhost/api/sales"));
  const hiddenBody = await hiddenList.json() as {
    sales: unknown[];
    canViewList: boolean;
    hasMore: boolean;
    nextOffset: number | null;
  };
  assert.deepEqual(hiddenBody, {
    sales: [],
    permissions: { add: true, canOpenDetail: false, canManageLifecycle: false },
    canViewList: false,
    hasMore: false,
    nextOffset: null,
  });
  assert.deepEqual(creator.calls.from, []);

  const detailOperator = makeContext(["edit_sale_detail", "delete_sale_detail"]);
  setApiContext(detailOperator.context);
  const actionOnlyList = await GET(new Request("http://localhost/api/sales"));
  assert.equal(actionOnlyList.status, 200);
  assert.deepEqual(await actionOnlyList.json(), {
    sales: [],
    permissions: { add: false, canOpenDetail: true, canManageLifecycle: false },
    canViewList: false,
    hasMore: false,
    nextOffset: null,
  });
  assert.deepEqual(detailOperator.calls.rpc, []);
  assert.deepEqual(detailOperator.calls.from, []);

  const administrator = makeContext(["view_sale_detail", "delete_sale"]);
  setApiContext(administrator.context);
  const deniedInactive = await GET(new Request("http://localhost/api/sales?includeDeleted=true"));
  assert.equal(deniedInactive.status, 403);
  assert.deepEqual(administrator.calls.from, []);
  assert.deepEqual(administrator.calls.rpc, []);

  const adminWithoutDetail = makeContext(["delete_sale"], {}, {}, "admin");
  setApiContext(adminWithoutDetail.context);
  const noDetailView = await GET(new Request("http://localhost/api/sales?includeDeleted=true"));
  assert.equal(noDetailView.status, 403);
  assert.deepEqual(adminWithoutDetail.calls.rpc, []);
});

test("authorized Admins get status/stamp and may include inactive Sales", async () => {
  const { context, calls } = makeContext(
    ["view_sale_detail", "delete_sale"],
    {
      sales_admin_list_page: {
        data: [{
          transno: "TR000001",
          salesdate: "2026-12-01",
          custno: "C0001",
          empno: "00001",
          transaction_total: null,
          is_deleted: true,
          stamp: "DELETE princessbea 2026-12-03 07:10 PM",
        }],
        error: null,
      },
    },
    {},
    "admin",
  );
  setApiContext(context);

  const response = await GET(new Request("http://localhost/api/sales?includeDeleted=true"));
  const body = await response.json() as {
    sales: Array<{ is_deleted: boolean; stamp: string; transaction_total: number | null }>;
    permissions: { canManageLifecycle: boolean };
  };
  assert.equal(response.status, 200);
  assert.equal(body.permissions.canManageLifecycle, true);
  assert.deepEqual(body.sales[0], {
    transno: "TR000001",
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00001",
    transaction_total: null,
    is_deleted: true,
    stamp: "DELETE princessbea 2026-12-03 07:10 PM",
  });
  assert.deepEqual(calls.rpc, [{
    name: "sales_admin_list_page",
    params: { p_search: null, p_limit: 51, p_offset: 0, p_include_deleted: true },
  }]);
});

test("sales search is passed as data and invalid or high offsets are rejected", async () => {
  const { context, calls } = makeContext(["view_sale_detail"], {
    sales_list_page: { data: [], error: null },
  });
  setApiContext(context);

  const invalidOffset = await GET(new Request("http://localhost/api/sales?offset=1.5"));
  assert.equal(invalidOffset.status, 400);
  assert.deepEqual(calls.from, []);

  const highOffset = await GET(new Request("http://localhost/api/sales?offset=10001"));
  assert.equal(highOffset.status, 400);
  assert.deepEqual(calls.from, []);

  const response = await GET(new Request("http://localhost/api/sales?q=TR%2C%28%25%29_"));
  assert.equal(response.status, 200);
  assert.deepEqual(calls.rpc, [{
    name: "sales_list_page",
    params: { p_search: "TR,(%)_", p_limit: 51, p_offset: 0 },
  }]);
  assert.deepEqual(calls.from, []);
});

test("POST creates through create_sale and reports whether the caller can open Sale Detail", async () => {
  const { context, calls } = makeContext(["add_sale"], {
    create_sale: { data: [{ transno: "TR000123" }], error: null },
  });
  setApiContext(context);

  const response = await POST(postRequest({
    salesdate: "2026-12-01",
    custno: "c0001",
    empno: "00005",
  }));
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.deepEqual(body, {
    sale: { transno: "TR000123" },
    permissions: { canOpenDetail: false },
  });
  assert.deepEqual(calls.rpc, [{
    name: "create_sale",
    params: { p_salesdate: "2026-12-01", p_custno: "C0001", p_empno: "00005" },
  }]);
  assert.deepEqual(calls.from, []);
});

test("POST exposes a Sale Detail continuation to callers with any Sale Detail action right", async () => {
  const { context } = makeContext(["add_sale", "delete_sale_detail"], {
    create_sale: { data: [{ transno: "TR000124" }], error: null },
  });
  setApiContext(context);

  const response = await POST(postRequest({
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00005",
  }));
  assert.deepEqual(await response.json(), {
    sale: { transno: "TR000124" },
    permissions: { canOpenDetail: true },
  });
});

test("POST enforces add_sale and input validation before calling the RPC", async () => {
  const deniedSetup = makeContext([]);
  setApiContext(deniedSetup.context);
  const denied = await POST(postRequest({
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00005",
  }));
  assert.equal(denied.status, 403);
  assert.deepEqual(deniedSetup.calls.rpc, []);
  assert.deepEqual(deniedSetup.calls.from, []);

  const invalidSetup = makeContext(["add_sale"]);
  setApiContext(invalidSetup.context);
  const invalidDate = await POST(postRequest({
    salesdate: "2026-02-30",
    custno: "C0001",
    empno: "00005",
  }));
  const invalidDateBody = await invalidDate.json() as { fieldErrors: Record<string, string> };
  assert.equal(invalidDate.status, 400);
  assert.ok(invalidDateBody.fieldErrors.salesdate);

  const suppliedNumber = await POST(postRequest({
    salesdate: "2026-12-01",
    custno: "C0001",
    empno: "00005",
    transno: "TR999999",
  }));
  const suppliedNumberBody = await suppliedNumber.json() as { fieldErrors: Record<string, string> };
  assert.equal(suppliedNumber.status, 400);
  assert.ok(suppliedNumberBody.fieldErrors.transno);
  assert.deepEqual(invalidSetup.calls.rpc, []);
});

test("POST maps create_sale errors to safe responses", async () => {
  const cases = [
    { code: "42501", status: 403, error: "You do not have permission to perform this action." },
    { code: "23503", status: 400, error: "The selected customer or employee is no longer eligible." },
    { code: "22023", status: 400, error: "The submitted values do not meet the data requirements." },
    { code: "2200H", status: 503, error: "Sales transaction number space is exhausted." },
    { code: "XX000", status: 500, error: "The record could not be saved." },
  ];

  for (const expected of cases) {
    const { context, calls } = makeContext(["add_sale"], {
      create_sale: {
        data: null,
        error: { code: expected.code, message: "sensitive database detail" },
      },
    });
    setApiContext(context);

    const response = await POST(postRequest({
      salesdate: "2026-12-01",
      custno: "C0001",
      empno: "00005",
    }));
    const body = await response.json() as { error: string };

    assert.equal(response.status, expected.status);
    assert.equal(body.error, expected.error);
    assert.doesNotMatch(JSON.stringify(body), /sensitive database detail/);
    assert.deepEqual(calls.from, []);
  }
});

test("a payment-only account can open a known sale without reading the Sales list", async () => {
  const operator = makeContext(["add_payment"]);
  setApiContext(operator.context);
  const response = await GET(new Request("http://localhost/api/sales"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    sales: [],
    permissions: { add: false, canOpenDetail: true, canManageLifecycle: false },
    canViewList: false,
    hasMore: false,
    nextOffset: null,
  });
  assert.deepEqual(operator.calls.rpc, []);
  assert.deepEqual(operator.calls.from, []);
});

test("Sales list reports Edit Sale access and flags missing manager grants", async () => {
  for (const role of ["admin", "superadmin", "user"] as const) {
    for (const editHeader of [false, true]) {
      const rights = editHeader ? ["view_sale_detail", "edit_sale"] : ["view_sale_detail"];
      const { context } = makeContext(rights, { sales_list_page: { data: [], error: null } }, {}, role);
      setApiContext(context);

      const response = await GET(new Request("http://localhost/api/sales"));
      assert.equal(response.status, 200);
      const body = await response.json() as {
        permissions: { editHeader?: boolean; editHeaderNeedsGrant?: boolean };
      };
      assert.equal(body.permissions.editHeader, editHeader ? true : undefined);
      assert.equal(body.permissions.editHeaderNeedsGrant, !editHeader && role !== "user" ? true : undefined);
    }
  }
});
