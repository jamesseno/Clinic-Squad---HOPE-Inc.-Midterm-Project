import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

type Result = { data: unknown; error: { code?: string; message?: string } | null };

const apiMockUrl = `data:text/javascript,${encodeURIComponent(`
export async function getSprint2ApiContext() {
  return globalThis.__jobHistoryApiContext;
}
export function mapBusinessDatabaseError(error) {
  if (error.code === "42501") return { status: 403, error: "You do not have permission to perform this action." };
  return { status: 500, error: "The record could not be saved." };
}
export function hasRight(context, right) {
  return context.access.rights.has(right);
}
export function isManager(access) {
  return access.roleCode === "admin" || access.roleCode === "superadmin";
}
`)}`;
const nextServerMockUrl = `data:text/javascript,${encodeURIComponent(
  "export const NextResponse = { json: (body, init) => Response.json(body, init) }",
)}`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@/lib/sprint2-api") return { url: apiMockUrl, shortCircuit: true };
    if (specifier === "@/lib/job-history-validation") {
      return { url: new URL("../lib/job-history-validation.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "@/lib/job-history-api") {
      return { url: new URL("../lib/job-history-api.ts", import.meta.url).href, shortCircuit: true };
    }
    if (specifier === "next/server") return { url: nextServerMockUrl, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { PATCH, DELETE, POST: restoreJobHistory } = await import(
  new URL("../app/api/employees/[empno]/jobs/[jobcode]/[effdate]/route.ts", import.meta.url).href
) as {
  PATCH(request: Request, context: { params: Promise<{ empno: string; jobcode: string; effdate: string }> }): Promise<Response>;
  DELETE(request: Request, context: { params: Promise<{ empno: string; jobcode: string; effdate: string }> }): Promise<Response>;
  POST(request: Request, context: { params: Promise<{ empno: string; jobcode: string; effdate: string }> }): Promise<Response>;
};
const { POST: createJobHistory } = await import(
  new URL("../app/api/employees/[empno]/jobs/route.ts", import.meta.url).href
) as { POST(request: Request, context: { params: Promise<{ empno: string }> }): Promise<Response> };

function makeQuery(result: Result, calls: Array<{ method: string; args: unknown[] }>) {
  const query = new Proxy({}, {
    get(_target, property) {
      if (property === "then") {
        return (onFulfilled: (value: Result) => unknown, onRejected: (reason: unknown) => unknown) =>
          Promise.resolve(result).then(onFulfilled, onRejected);
      }
      return (...args: unknown[]) => {
        calls.push({ method: String(property), args });
        return property === "maybeSingle" || property === "single" ? Promise.resolve(result) : query;
      };
    },
  });
  return query;
}

function makeContext(
  rights: string[],
  options: {
    role?: "user" | "admin" | "superadmin";
    rpcResult?: Result;
    adminResults?: Result[];
    sessionResult?: Result;
  } = {},
) {
  const calls = {
    rpc: [] as Array<{ name: string; args: unknown }>,
    sessionFrom: [] as string[],
    sessionQuery: [] as Array<{ method: string; args: unknown[] }>,
    adminFrom: [] as string[],
    adminQuery: [] as Array<{ method: string; args: unknown[] }>,
  };
  const adminResults = [...(options.adminResults ?? [])];
  const context = {
    ok: true,
    access: { roleCode: options.role ?? "user", rights: new Set(rights) },
    session: {
      rpc: async (name: string, args: unknown) => {
        calls.rpc.push({ name, args });
        return options.rpcResult ?? { data: null, error: null };
      },
      from: (table: string) => {
        calls.sessionFrom.push(table);
        return makeQuery(options.sessionResult ?? { data: null, error: null }, calls.sessionQuery);
      },
    },
    admin: {
      from: (table: string) => {
        calls.adminFrom.push(table);
        return makeQuery(adminResults.shift() ?? { data: null, error: null }, calls.adminQuery);
      },
    },
  };
  return { context, calls };
}

function setContext(context: unknown) {
  (globalThis as typeof globalThis & { __jobHistoryApiContext?: unknown }).__jobHistoryApiContext = context;
}

const route = { params: Promise.resolve({ empno: "qa001", jobcode: "qa01", effdate: "2025-01-01" }) };
const url = "http://localhost/api/employees/QA001/jobs/QA01/2025-01-01";
const jsonRequest = (method: string, payload: unknown) => new Request(url, {
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});
const createRequest = (payload: unknown) => new Request("http://localhost/api/employees/QA001/jobs", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(payload),
});

test("write-only salary PATCH uses the void RPC and returns no Job History row", async () => {
  const { context, calls } = makeContext(["edit_job_history"]);
  setContext(context);

  const response = await PATCH(jsonRequest("PATCH", { salary: 54321.99 }), route);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(calls.rpc, [{
    name: "update_job_history_salary",
    args: { p_empno: "QA001", p_jobcode: "QA01", p_effdate: "2025-01-01", p_salary: 54321.99 },
  }]);
  assert.deepEqual(calls.sessionFrom, []);
  assert.deepEqual(body, { success: true });
  assert.equal("salary" in body, false);
});

test("viewer salary PATCH uses the RPC and returns the permitted row", async () => {
  const row = { empno: "QA001", jobcode: "QA01", effdate: "2025-01-01", salary: 54321.99, deptcode: "QAT" };
  const { context, calls } = makeContext(["view_job_history", "edit_job_history"], {
    adminResults: [
      { data: { empno: "QA001", is_deleted: false, sepdate: null }, error: null },
      { data: row, error: null },
    ],
  });
  setContext(context);

  const response = await PATCH(jsonRequest("PATCH", { salary: 54321.99 }), route);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(calls.rpc, [{
    name: "update_job_history_salary",
    args: { p_empno: "QA001", p_jobcode: "QA01", p_effdate: "2025-01-01", p_salary: 54321.99 },
  }]);
  assert.deepEqual(body, { jobHistory: row });
});

test("write-only add inserts without RETURNING a protected row", async () => {
  const { context, calls } = makeContext(["add_job_history"], {
    adminResults: [{ data: { empno: "QA001", is_deleted: false, sepdate: null }, error: null }],
  });
  setContext(context);

  const response = await createJobHistory(createRequest({
    jobcode: "QA01",
    effdate: "2025-01-02",
    salary: 12345.67,
    deptcode: "QAT",
  }), { params: Promise.resolve({ empno: "qa001" }) });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.deepEqual(body, { success: true });
  assert.deepEqual(calls.rpc, [{
    name: "insert_job_history",
    args: { p_empno: "QA001", p_jobcode: "QA01", p_effdate: "2025-01-02", p_salary: 12345.67, p_deptcode: "QAT" },
  }]);
  assert.deepEqual(calls.sessionFrom, []);
  assert.deepEqual(calls.adminFrom, ["employee"]);
  assert.equal("salary" in body, false);
  assert.equal("jobHistory" in body, false);
});

test("viewer add retains its permitted row response", async () => {
  const row = { empno: "QA001", jobcode: "QA01", effdate: "2025-01-02", salary: 12345.67, deptcode: "QAT" };
  const { context, calls } = makeContext(["add_job_history", "view_job_history"], {
    adminResults: [
      { data: { empno: "QA001", is_deleted: false, sepdate: null }, error: null },
      { data: row, error: null },
    ],
  });
  setContext(context);

  const response = await createJobHistory(createRequest({
    jobcode: "QA01", effdate: "2025-01-02", salary: 12345.67, deptcode: "QAT",
  }), { params: Promise.resolve({ empno: "qa001" }) });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.deepEqual(body, { jobHistory: row });
  assert.deepEqual(calls.rpc, [{
    name: "insert_job_history",
    args: { p_empno: "QA001", p_jobcode: "QA01", p_effdate: "2025-01-02", p_salary: 12345.67, p_deptcode: "QAT" },
  }]);
  assert.deepEqual(calls.sessionFrom, []);
  assert.deepEqual(calls.adminFrom, ["employee", "jobhistory"]);
});

test("write-only PATCH rejects position changes without view access", async () => {
  const { context, calls } = makeContext(["edit_job_history"]);
  setContext(context);

  const response = await PATCH(jsonRequest("PATCH", { salary: 54321.99, deptcode: "QAT" }), route);

  assert.equal(response.status, 403);
  assert.deepEqual(calls.rpc, []);
  assert.deepEqual(calls.sessionFrom, []);
});

test("delete and restore use the void RPC without returning a protected row", async () => {
  for (const operation of [
    { method: DELETE, requestMethod: "DELETE", initial: false, target: true },
    { method: restoreJobHistory, requestMethod: "POST", initial: true, target: false },
  ]) {
    const { context, calls } = makeContext(["delete_job_history"], {
      role: operation.requestMethod === "POST" ? "admin" : "user",
      adminResults: [
        { data: { is_deleted: operation.initial }, error: null },
        { data: { is_deleted: operation.target }, error: null },
      ],
    });
    setContext(context);

    const response = await operation.method(new Request(url, { method: operation.requestMethod }), route);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(calls.rpc, [{
      name: "set_job_history_deleted",
      args: { p_empno: "QA001", p_jobcode: "QA01", p_effdate: "2025-01-01", p_is_deleted: operation.target },
    }]);
    assert.deepEqual(calls.sessionFrom, []);
    assert.deepEqual(body, { success: true });
    assert.equal("salary" in body, false);
  }
});

test("write RPC permission errors remain safe", async () => {
  const { context, calls } = makeContext(["edit_job_history"], {
    rpcResult: { data: null, error: { code: "42501", message: "sensitive permission detail" } },
  });
  setContext(context);

  const response = await PATCH(jsonRequest("PATCH", { salary: 54321.99 }), route);
  const body = await response.json() as { error: string };

  assert.equal(response.status, 403);
  assert.equal(body.error, "You do not have permission to perform this action.");
  assert.doesNotMatch(JSON.stringify(body), /sensitive permission detail/);
  assert.equal(calls.rpc.length, 1);
});
