import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

interface QueryResult {
  data: unknown[] | null;
  error: { code?: string; message?: string } | null;
}

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() {
  return globalThis.__reportsApiContext;
}
export function hasRight(context, right) {
  return context.access.rights.has(right);
}
export function mapBusinessDatabaseError(error) {
  return error.code === "42501"
    ? { status: 403, error: "You do not have permission to view this report." }
    : { status: 500, error: "The report could not be loaded." };
}
`)}`;
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { GET } = await import(new URL("../app/api/reports/route.ts", import.meta.url).href) as {
  GET(request: Request): Promise<Response>;
};

function makeQuery(table: string, result: QueryResult, calls: Array<{ table: string; method: string; args: unknown[] }>) {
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
  employeeRows: unknown[] = [],
  tableRows: Record<string, unknown[]> = {},
) {
  const calls = {
    rpc: [] as Array<{ name: string; params: unknown }>,
    from: [] as string[],
    query: [] as Array<{ table: string; method: string; args: unknown[] }>,
  };
  const context = {
    ok: true,
    access: { rights: new Set(rights) },
    session: {
      rpc: async (name: string, params: unknown) => {
        calls.rpc.push({ name, params });
        return rpcResults[name] ?? { data: [], error: null };
      },
    },
    admin: {
      from: (table: string) => {
        calls.from.push(table);
        return makeQuery(table, { data: tableRows[table] ?? employeeRows, error: null }, calls.query);
      },
    },
  };
  return { context, calls };
}

function setApiContext(context: unknown) {
  (globalThis as typeof globalThis & { __reportsApiContext?: unknown }).__reportsApiContext = context;
}

function getRequest(query: string) {
  return new Request(`http://localhost/api/reports${query}`);
}

test("report access is checked before running a report RPC", async () => {
  const { context, calls } = makeContext([]);
  setApiContext(context);

  const response = await GET(getRequest("?report=product_master_list&asOf=2026-12-03"));
  assert.equal(response.status, 403);
  assert.deepEqual(calls.rpc, []);
});

test("unsupported report names are rejected as invalid input", async () => {
  const { context, calls } = makeContext([]);
  setApiContext(context);

  const response = await GET(getRequest("?report=toString"));
  assert.equal(response.status, 400);
  assert.deepEqual(calls.rpc, []);
});

test("Product Master uses its right, as-of date, and server-filtered search", async () => {
  const { context, calls } = makeContext(["product_master_list"], {
    report_product_master_list: {
      data: [
        { prodcode: "P0001", description: "Sterile Gauze", unit: "box", effdate: "2026-01-01", unitprice: "12.50" },
        { prodcode: "P0002", description: "Gloves", unit: "box", effdate: null, unitprice: null },
      ],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=product_master_list&asOf=2026-12-03&q=gauze"));
  const body = await response.json() as { rows: unknown[] };
  assert.equal(response.status, 200);
  assert.equal(body.rows.length, 1);
  assert.deepEqual(calls.rpc, [{ name: "report_product_master_list", params: { p_as_of: "2026-12-03" } }]);
});

test("Active Employees uses its report right and filters the returned employee rows", async () => {
  const { context, calls } = makeContext(["active_employees"], {
    report_active_employees: {
      data: [
        { empno: "E0001", firstname: "Ava", lastname: "Ng", jobdesc: null },
        { empno: "E0002", firstname: "Ben", lastname: "Lee", jobdesc: "Nurse" },
      ],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=active_employees&asOf=2026-12-03&q=lee"));
  const body = await response.json() as { rows: unknown[] };
  assert.equal(response.status, 200);
  assert.equal(body.rows.length, 1);
  assert.deepEqual(calls.rpc, [{
    name: "report_active_employees",
    params: { p_as_of: "2026-12-03", p_empno: null },
  }]);
});

test("Product Master search matches product code or description, not other columns", async () => {
  const { context } = makeContext(["product_master_list"], {
    report_product_master_list: {
      data: [{ prodcode: "P0001", description: "Sterile Gauze", unit: "box", effdate: "2026-01-01", unitprice: "12.50" }],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=product_master_list&asOf=2026-12-03&q=box"));
  const body = await response.json() as { rows: unknown[] };
  assert.equal(response.status, 200);
  assert.deepEqual(body.rows, []);
});

test("All Employees restricts inactive rows to callers with delete_employee", async () => {
  const { context, calls } = makeContext(["all_employees"], {
    report_all_employees: {
      data: [
        { empno: "E0001", firstname: "Ava", lastname: "Ng", is_deleted: false },
        { empno: "E0002", firstname: "Ben", lastname: "Lee", is_deleted: true },
      ],
      error: null,
    },
  });
  setApiContext(context);

  const denied = await GET(getRequest("?report=all_employees&asOf=2026-12-03&status=inactive"));
  assert.equal(denied.status, 403);
  assert.deepEqual(calls.rpc, []);
});

test("All Employees separates active, separated, and soft-deleted record status", async () => {
  const { context, calls } = makeContext(["all_employees", "delete_employee"], {
    report_all_employees: {
      data: [
        { empno: "E0001", firstname: "Ava", lastname: "Ng", sepdate: null, is_deleted: false },
        { empno: "E0002", firstname: "Ben", lastname: "Lee", sepdate: "2025-01-01", is_deleted: false },
        { empno: "E0003", firstname: "Cam", lastname: "Wu", sepdate: null, is_deleted: true },
      ],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=all_employees&asOf=2026-12-03&status=separated"));
  const body = await response.json() as {
    rows: Array<{ empno: string; is_deleted: boolean; sepdate: string | null }>;
    canViewInactive: boolean;
  };
  assert.equal(response.status, 200);
  assert.equal(body.canViewInactive, true);
  assert.deepEqual(body.rows.map((row) => row.empno), ["E0002"]);
  assert.deepEqual(calls.rpc, [{
    name: "report_all_employees",
    params: { p_as_of: "2026-12-03", p_empno: null },
  }]);
});

test("All Employees can include active and separated rows without soft-delete access", async () => {
  const { context } = makeContext(["all_employees"], {
    report_all_employees: {
      data: [
        { empno: "E0001", sepdate: null, is_deleted: false },
        { empno: "E0002", sepdate: "2025-01-01", is_deleted: false },
      ],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=all_employees&asOf=2026-12-03&status=all"));
  const body = await response.json() as { rows: Array<{ empno: string }> };
  assert.equal(response.status, 200);
  assert.deepEqual(body.rows.map((row) => row.empno), ["E0001", "E0002"]);
});

test("Employee Job History requires view_job_history and a selected employee/date range", async () => {
  const { context, calls } = makeContext(["employee_job_history"]);
  setApiContext(context);

  const denied = await GET(getRequest("?report=employee_job_history&empno=E0001&from=2020-01-01&to=2026-12-03"));
  assert.equal(denied.status, 403);
  assert.deepEqual(calls.rpc, []);

  const { context: allowed, calls: allowedCalls } = makeContext(
    ["employee_job_history", "view_job_history"],
    { report_employee_job_history: { data: [{ empno: "E0001", salary: "50000.00" }], error: null } },
  );
  setApiContext(allowed);
  const invalid = await GET(getRequest("?report=employee_job_history&from=2026-12-03&to=2020-01-01&empno=E0001"));
  assert.equal(invalid.status, 400);
  assert.deepEqual(allowedCalls.rpc, []);

  const response = await GET(getRequest("?report=employee_job_history&from=2020-01-01&to=2026-12-03&empno=E0001"));
  assert.equal(response.status, 200);
  assert.deepEqual(allowedCalls.rpc, [{
    name: "report_employee_job_history",
    params: { p_empno: "E0001", p_from: "2020-01-01", p_to: "2026-12-03" },
  }]);
});

test("Employee selector exposes only names and active IDs to authorized history viewers", async () => {
  const { context, calls } = makeContext(
    ["employee_job_history", "view_job_history"],
    {},
    [
      { empno: "E0001", firstname: "Ava", lastname: "Ng" },
      { empno: "E0002", firstname: "Ben", lastname: "Lee" },
    ],
  );
  setApiContext(context);

  const response = await GET(getRequest("?report=employee_job_history&mode=employees&q=ava"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    employees: [{ empno: "E0001", firstname: "Ava", lastname: "Ng" }],
  });
  assert.deepEqual(calls.from, ["employee"]);
  assert.deepEqual(calls.query.map(({ method, args }) => [method, ...args]), [
    ["select", "empno, firstname, lastname"],
    ["eq", "is_deleted", false],
    ["order", "lastname", { ascending: true }],
    ["order", "firstname", { ascending: true }],
    ["limit", 1000],
  ]);
  assert.deepEqual(calls.rpc, []);
});

test("Employee options are not read without both report and history rights", async () => {
  const { context, calls } = makeContext(["employee_job_history"]);
  setApiContext(context);

  const response = await GET(getRequest("?report=employee_job_history&mode=employees"));
  assert.equal(response.status, 403);
  assert.deepEqual(calls.from, []);
});

test("Top Customers uses its report right and applies the date range and Top N", async () => {
  const { context, calls } = makeContext(["top_customers"], {
    report_top_customers: {
      data: [{ rank: 1, custno: "C0001", custname: "Hope Clinic", total_sales: "412.50" }],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=top_customers&from=2026-12-01&to=2026-12-31&topN=5"));
  const body = await response.json() as { rows: Array<{ total_sales: string }> };
  assert.equal(response.status, 200);
  assert.equal(body.rows[0].total_sales, "412.50");
  assert.deepEqual(calls.rpc, [{
    name: "report_top_customers",
    params: { p_from: "2026-12-01", p_to: "2026-12-31", p_top_n: 5, p_empno: null },
  }]);
});

test("Top Products uses its report right and passes the ranked aggregate query", async () => {
  const { context, calls } = makeContext(["top_products"], {
    report_top_products: {
      data: [{ rank: 1, prodcode: "P0001", description: "Gauze", total_qty: "30.00", total_amount: "412.50" }],
      error: null,
    },
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=top_products&from=2026-12-01&to=2026-12-31&topN=5"));
  const body = await response.json() as { rows: Array<{ rank: number; total_qty: string }> };
  assert.equal(response.status, 200);
  assert.equal(body.rows[0].rank, 1);
  assert.equal(body.rows[0].total_qty, "30.00");
  assert.deepEqual(calls.rpc, [{
    name: "report_top_products",
    params: { p_from: "2026-12-01", p_to: "2026-12-31", p_top_n: 5, p_empno: null },
  }]);
});

test("Top Sales is denied without its report right before reading the report", async () => {
  const { context, calls } = makeContext(["top_customers"]);
  setApiContext(context);

  const response = await GET(getRequest("?report=top_sales&from=2026-12-01&to=2026-12-31&topN=10"));
  assert.equal(response.status, 403);
  assert.deepEqual(calls.rpc, []);
  assert.deepEqual(calls.from, []);
});

test("Top Sales returns names from narrow lookups after its authorized RPC", async () => {
  const { context, calls } = makeContext(["top_sales"], {
    report_top_sales: {
      data: [{ rank: 1, transno: "T0000001", salesdate: "2026-12-01", custno: "C0001", empno: "E0001", total_amount: "120.00" }],
      error: null,
    },
  }, [], {
    customer: [{ custno: "C0001", custname: "Hope Clinic", is_deleted: false }],
    employee: [{ empno: "E0001", firstname: "Ada", lastname: "Reed", is_deleted: false }],
  });
  setApiContext(context);

  const response = await GET(getRequest("?report=top_sales&from=2026-12-01&to=2026-12-31&topN=5"));
  const body = await response.json() as { rows: Array<{ customerName: string; employeeName: string }> };
  assert.equal(response.status, 200);
  assert.equal(body.rows[0].customerName, "Hope Clinic");
  assert.equal(body.rows[0].employeeName, "Ada Reed");
  assert.deepEqual(calls.rpc, [{
    name: "report_top_sales",
    params: { p_from: "2026-12-01", p_to: "2026-12-31", p_top_n: 5, p_empno: null },
  }]);
  assert.deepEqual(calls.query.map(({ table, method, args }) => [table, method, ...args]), [
    ["customer", "select", "custno, custname"],
    ["customer", "eq", "is_deleted", false],
    ["customer", "in", "custno", ["C0001"]],
    ["employee", "select", "empno, firstname, lastname"],
    ["employee", "eq", "is_deleted", false],
    ["employee", "in", "empno", ["E0001"]],
  ]);
});

test("ranked report filters reject invalid dates and Top N before running an RPC", async () => {
  const { context, calls } = makeContext(["top_products"]);
  setApiContext(context);

  const reversed = await GET(getRequest("?report=top_products&from=2026-12-31&to=2026-12-01&topN=10"));
  assert.equal(reversed.status, 400);
  const outOfRange = await GET(getRequest("?report=top_products&from=2026-12-01&to=2026-12-31&topN=101"));
  assert.equal(outOfRange.status, 400);
  assert.deepEqual(calls.rpc, []);
});
