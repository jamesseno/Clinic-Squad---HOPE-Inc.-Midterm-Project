import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const collectionPath = path.join(process.cwd(), "app/api/employees/[empno]/jobs/route.ts");
const entryPath = path.join(process.cwd(), "app/api/employees/[empno]/jobs/[jobcode]/[effdate]/route.ts");

function setup({ role = "user", rights = [], history = [], current = null, rpcError = null, employeeDeleted = false, employeeSepdate = null, contextResult = null, historyReadError = null } = {}) {
  const state = {
    history: structuredClone(history),
    current,
    rpcCalls: [],
    queries: [],
    rpcError,
    historyReadError,
  };
  const employee = { empno: "E001", is_deleted: employeeDeleted, sepdate: employeeSepdate };

  function client(kind) {
    return {
      auth: { getUser: async () => ({ data: { user: { id: "u1" } }, error: null }) },
      async rpc(name, args) {
        state.rpcCalls.push({ name, args });
        if (state.rpcError) return { data: null, error: state.rpcError };

        if (name === "insert_job_history") {
          state.history.push({
            empno: args.p_empno,
            jobcode: args.p_jobcode,
            effdate: args.p_effdate,
            salary: args.p_salary,
            deptcode: args.p_deptcode,
            is_deleted: false,
            stamp: "ADD Admin 2026-12-05",
          });
        } else if (name === "update_job_history_salary") {
          const row = state.history.find((item) => item.empno === args.p_empno
            && item.jobcode === args.p_jobcode && item.effdate === args.p_effdate && !item.is_deleted);
          if (row) row.salary = args.p_salary;
        } else if (name === "update_job_history") {
          const row = state.history.find((item) => item.empno === args.p_empno
            && item.jobcode === args.p_old_jobcode && item.effdate === args.p_old_effdate && !item.is_deleted);
          if (row) Object.assign(row, {
            jobcode: args.p_jobcode,
            effdate: args.p_effdate,
            salary: args.p_salary,
            deptcode: args.p_deptcode,
          });
        } else if (name === "set_job_history_deleted") {
          const row = state.history.find((item) => item.empno === args.p_empno
            && item.jobcode === args.p_jobcode && item.effdate === args.p_effdate);
          if (row) row.is_deleted = args.p_is_deleted;
        }
        return { data: null, error: null };
      },
      from(table) {
        const query = { kind, table, filters: [], order: null, one: false };
        state.queries.push(query);
        const builder = {
          select(columns) { query.columns = columns; return builder; },
          eq(column, value) { query.filters.push([column, value]); return builder; },
          order(column, options = {}) { query.order = [column, options.ascending !== false]; return builder; },
          maybeSingle() { query.one = true; return builder; },
          then(resolve, reject) {
            if (table === "jobhistory" && kind === "admin" && state.historyReadError) {
              return Promise.resolve({ data: null, error: state.historyReadError }).then(resolve, reject);
            }
            let data = table === "employee" && kind === "admin"
              ? employee
              : table === "employee_current_job" ? state.current
                : table === "jobhistory" ? state.history : [];
            if (Array.isArray(data)) {
              data = data.filter((row) => query.filters.every(([column, value]) => row[column] === value));
              if (query.order) {
                const [column, ascending] = query.order;
                data = data.toSorted((left, right) => String(left[column]).localeCompare(String(right[column])) * (ascending ? 1 : -1));
              }
            } else if (data && query.filters.some(([column, value]) => data[column] !== value)) data = null;
            if (query.columns && Array.isArray(data)) {
              const fields = query.columns.split(",").map((field) => field.trim());
              data = data.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]])));
            } else if (query.columns && data) {
              const fields = query.columns.split(",").map((field) => field.trim());
              data = Object.fromEntries(fields.map((field) => [field, data[field]]));
            }
            if (query.one) data = Array.isArray(data) ? data[0] ?? null : data;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          },
        };
        return builder;
      },
    };
  }

  const session = client("session");
  const admin = client("admin");
  const modules = new Map();
  const context = {
    ok: true,
    session,
    admin,
    access: { roleCode: role, rights: new Set(rights) },
  };
  function load(filename) {
    filename = path.resolve(filename);
    if (modules.has(filename)) return modules.get(filename).exports;
    const loadedModule = { exports: {} };
    modules.set(filename, loadedModule);
    const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const nativeRequire = createRequire(filename);
    const localRequire = (id) => {
      if (id === "next/server") return { NextResponse: { json: (body, init) => Response.json(body, init) } };
      if (id === "@/lib/sprint2-api") return {
        getSprint2ApiContext: async () => contextResult ?? context,
        hasRight: (ctx, right) => ctx.access.rights.has(right),
        isManager: (access) => access.roleCode === "admin" || access.roleCode === "superadmin",
        mapBusinessDatabaseError: (error) => ({
          status: error.code === "23505" ? 409 : error.code === "42501" ? 403 : 500,
          error: error.code === "23505" ? "A record with that effective date already exists." : "The record could not be saved.",
        }),
      };
      if (id.startsWith("@/")) return load(path.join(process.cwd(), id.slice(2) + ".ts"));
      return nativeRequire(id);
    };
    vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename })(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return { state, load };
}

async function call(fixture, filename, method, { empno = "E001", jobcode = "AN1", effdate = "2024-01-01", body } = {}) {
  assert.ok(fs.existsSync(filename), `Missing route handler: ${filename}`);
  const route = fixture.load(filename);
  const request = new Request("http://localhost/api/employees/E001/jobs", {
    method,
    ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const handler = route[method];
  assert.equal(typeof handler, "function", `${method} handler is missing`);
  const response = filename === collectionPath
    ? await handler(request, { params: Promise.resolve({ empno }) })
    : await handler(request, { params: Promise.resolve({ empno, jobcode, effdate }) });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

const activeHistory = [
  { empno: "E001", jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR", is_deleted: false, stamp: "ADD Admin" },
  { empno: "E001", jobcode: "AN2", effdate: "2021-01-01", salary: 58000, deptcode: "OPS", is_deleted: false, stamp: "ADD Admin" },
  { empno: "E001", jobcode: "AN3", effdate: "2030-01-01", salary: 90000, deptcode: "OPS", is_deleted: false, stamp: "ADD Admin" },
];

test("history and salary reads require view_job_history before any history query", async () => {
  const fixture = setup({ history: activeHistory });
  const response = await call(fixture, collectionPath, "GET");
  assert.equal(response.status, 403);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory" || query.table === "employee_current_job"), false);
  assert.doesNotMatch(JSON.stringify(response.body), /salary|jobcode|effdate/i);
});

test("unauthenticated or inactive accounts cannot read or write Job History", async () => {
  for (const status of [401, 403]) {
    const fixture = setup({ contextResult: { ok: false, status, error: "Sign in to continue." } });
    const read = await call(fixture, collectionPath, "GET");
    const write = await call(fixture, collectionPath, "POST", {
      body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
    });
    assert.equal(read.status, status);
    assert.equal(write.status, status);
    assert.equal(fixture.state.queries.length, 0);
    assert.equal(fixture.state.rpcCalls.length, 0);
  }
});

test("view_job_history returns newest-first rows and identifies the latest non-future assignment", async () => {
  const fixture = setup({
    rights: ["view_job_history"],
    history: activeHistory,
    current: { empno: "E001", jobcode: "AN1", effdate: "2024-01-01" },
  });
  const response = await call(fixture, collectionPath, "GET");
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.jobs.map((row) => row.effdate), ["2030-01-01", "2024-01-01", "2021-01-01"]);
  assert.deepEqual(response.body.current, { jobcode: "AN1", effdate: "2024-01-01" });
  assert.equal(response.body.jobs[1].salary, 72000);
  assert.ok(response.body.jobs.every((row) => !("is_deleted" in row) && !("stamp" in row)));
  assert.equal(fixture.state.queries.some((query) => query.table === "employee_current_job"), true);
});

test("history viewers cannot read timelines for separated or inactive Employees", async () => {
  for (const employeeState of [{ employeeDeleted: true }, { employeeSepdate: "2025-01-31" }]) {
    const fixture = setup({ rights: ["view_job_history"], history: activeHistory, ...employeeState });
    const response = await call(fixture, collectionPath, "GET");
    assert.equal(response.status, 404);
    assert.deepEqual(response.body, { error: "Employee not found." });
    assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
  }
});

test("history editors can submit a separated Employee's salary without reading the row back", async () => {
  const fixture = setup({
    rights: ["view_job_history", "edit_job_history"],
    employeeSepdate: "2025-01-31",
    history: activeHistory,
  });
  const response = await call(fixture, entryPath, "PATCH", { body: { salary: 73000 } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true });
  assert.equal(fixture.state.rpcCalls.length, 1);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
});

test("full Job History edits on a separated Employee omit row readback", async () => {
  const fixture = setup({
    rights: ["view_job_history", "edit_job_history"],
    employeeSepdate: "2025-01-31",
    history: activeHistory,
  });
  const response = await call(fixture, entryPath, "PATCH", {
    body: { jobcode: "AN2", effdate: "2024-02-01", salary: 76000, deptcode: "OPS" },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true });
  assert.equal(fixture.state.rpcCalls.length, 1);
  assert.equal(fixture.state.history[0].jobcode, "AN2");
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
});

test("write-only history creation uses insert RPC and returns no row or salary", async () => {
  const fixture = setup({ rights: ["add_job_history"] });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: " an1 ", effdate: "2024-01-01", salary: "72000.00", deptcode: " hr " },
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, { success: true });
  assert.deepEqual(fixture.state.rpcCalls, [{
    name: "insert_job_history",
    args: { p_empno: "E001", p_jobcode: "AN1", p_effdate: "2024-01-01", p_salary: 72000, p_deptcode: "HR" },
  }]);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
  assert.doesNotMatch(JSON.stringify(response.body), /salary|jobcode|effdate/i);
});

test("history creation for a separated Employee never reads the inserted row back", async () => {
  const fixture = setup({ rights: ["add_job_history", "view_job_history"], employeeSepdate: "2025-01-31" });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, { success: true });
  assert.equal(fixture.state.rpcCalls.length, 1);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
});

test("history cannot be added to an archived Employee", async () => {
  const fixture = setup({ rights: ["add_job_history"], employeeDeleted: true });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
  });
  assert.equal(response.status, 404);
  assert.equal(fixture.state.rpcCalls.length, 0);
});

test("view-authorized creation may return salary but does not disclose administrative fields", async () => {
  const fixture = setup({ rights: ["view_job_history", "add_job_history"] });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
  });
  assert.equal(response.status, 201);
  assert.equal(response.body.jobHistory.salary, 72000);
  assert.equal("is_deleted" in response.body.jobHistory, false);
  assert.equal("stamp" in response.body.jobHistory, false);
});

test("a successful create stays successful if the optional authorized readback fails", async () => {
  const fixture = setup({
    rights: ["view_job_history", "add_job_history"],
    historyReadError: { code: "XX000", message: "readback unavailable" },
  });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
  });
  assert.equal(response.status, 201);
  assert.deepEqual(response.body, { success: true });
  assert.equal(fixture.state.rpcCalls[0].name, "insert_job_history");
});

test("duplicate employee effective dates return a conflict from the unique constraint", async () => {
  const fixture = setup({ rights: ["add_job_history"], rpcError: { code: "23505", message: "duplicate active date" } });
  const response = await call(fixture, collectionPath, "POST", {
    body: { jobcode: "AN2", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
  });
  assert.equal(response.status, 409);
  assert.equal(fixture.state.rpcCalls[0].name, "insert_job_history");
});

test("unavailable or inactive assignment references return a neutral conflict", async () => {
  for (const code of ["55000", "23503"]) {
    const fixture = setup({ rights: ["add_job_history"], rpcError: { code, message: "private row detail" } });
    const response = await call(fixture, collectionPath, "POST", {
      body: { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" },
    });
    assert.equal(response.status, 409);
    assert.doesNotMatch(JSON.stringify(response.body), /employee|department|private row detail/i);
  }
});

test("invalid dates and salary precision are rejected before the add RPC", async () => {
  for (const body of [
    { jobcode: "AN1", effdate: "2024-02-30", salary: 72000, deptcode: "HR" },
    { jobcode: "AN1", effdate: "2024-01-01", salary: 72000.001, deptcode: "HR" },
  ]) {
    const fixture = setup({ rights: ["add_job_history"] });
    const response = await call(fixture, collectionPath, "POST", { body });
    assert.equal(response.status, 400);
    assert.equal(fixture.state.rpcCalls.length, 0);
  }
});

test("write-only salary edits call the salary RPC and never return history values", async () => {
  const fixture = setup({ rights: ["edit_job_history"], history: activeHistory });
  const response = await call(fixture, entryPath, "PATCH", { body: { salary: 73000 } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { success: true });
  assert.deepEqual(fixture.state.rpcCalls, [{
    name: "update_job_history_salary",
    args: { p_empno: "E001", p_jobcode: "AN1", p_effdate: "2024-01-01", p_salary: 73000 },
  }]);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
  assert.equal(fixture.state.queries.some((query) => query.table === "employee"), false);
  assert.doesNotMatch(JSON.stringify(response.body), /salary|jobcode|effdate/i);
});

test("view-authorized salary-only edits use the narrow salary RPC and return the updated row", async () => {
  const fixture = setup({ rights: ["view_job_history", "edit_job_history"], history: activeHistory });
  const response = await call(fixture, entryPath, "PATCH", { body: { salary: 73000 } });
  assert.equal(response.status, 200);
  assert.deepEqual(fixture.state.rpcCalls, [{
    name: "update_job_history_salary",
    args: { p_empno: "E001", p_jobcode: "AN1", p_effdate: "2024-01-01", p_salary: 73000 },
  }]);
  assert.equal(response.body.jobHistory.salary, 73000);
});

test("position edits without history-view rights are denied before mutation", async () => {
  const fixture = setup({ rights: ["edit_job_history"], history: activeHistory });
  const response = await call(fixture, entryPath, "PATCH", {
    body: { jobcode: "AN2", effdate: "2024-01-01", salary: 73000, deptcode: "OPS" },
  });
  assert.equal(response.status, 403);
  assert.equal(fixture.state.rpcCalls.length, 0);
  assert.equal(fixture.state.queries.some((query) => query.table === "jobhistory"), false);
});

test("view-authorized edits call the full update RPC and return the updated row", async () => {
  const fixture = setup({ rights: ["view_job_history", "edit_job_history"], history: activeHistory });
  const response = await call(fixture, entryPath, "PATCH", {
    body: { jobcode: "AN2", effdate: "2024-02-01", salary: 76000, deptcode: "OPS" },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(fixture.state.rpcCalls, [{
    name: "update_job_history",
    args: {
      p_empno: "E001",
      p_old_jobcode: "AN1",
      p_old_effdate: "2024-01-01",
      p_jobcode: "AN2",
      p_effdate: "2024-02-01",
      p_salary: 76000,
      p_deptcode: "OPS",
    },
  }]);
  assert.equal(response.body.jobHistory.salary, 76000);
  assert.equal(response.body.jobHistory.jobcode, "AN2");
});

test("editing onto another active row's effective date returns a conflict", async () => {
  const fixture = setup({
    rights: ["view_job_history", "edit_job_history"],
    history: activeHistory,
    rpcError: { code: "23505", message: "duplicate active date" },
  });
  const response = await call(fixture, entryPath, "PATCH", {
    body: { jobcode: "AN2", effdate: "2021-01-01", salary: 72000, deptcode: "OPS" },
  });
  assert.equal(response.status, 409);
});

test("delete and restore soft-toggle the same retained history row", async () => {
  const fixture = setup({
    role: "admin",
    rights: ["view_job_history", "delete_job_history"],
    history: [activeHistory[0]],
  });
  const deleted = await call(fixture, entryPath, "DELETE");
  assert.equal(deleted.status, 200);
  assert.deepEqual(deleted.body, { success: true });
  assert.deepEqual(fixture.state.rpcCalls[0], {
    name: "set_job_history_deleted",
    args: { p_empno: "E001", p_jobcode: "AN1", p_effdate: "2024-01-01", p_is_deleted: true },
  });
  assert.equal(fixture.state.history.length, 1);
  assert.equal(fixture.state.history[0].is_deleted, true);
  const managerRead = await call(fixture, collectionPath, "GET");
  assert.equal(managerRead.body.jobs.length, 1);
  assert.equal(managerRead.body.jobs[0].is_deleted, true);

  const hiddenFromUser = setup({ rights: ["view_job_history"], history: fixture.state.history });
  const userRead = await call(hiddenFromUser, collectionPath, "GET");
  assert.deepEqual(userRead.body.jobs, []);

  const restored = await call(fixture, entryPath, "POST");
  assert.equal(restored.status, 200);
  assert.deepEqual(fixture.state.rpcCalls[1], {
    name: "set_job_history_deleted",
    args: { p_empno: "E001", p_jobcode: "AN1", p_effdate: "2024-01-01", p_is_deleted: false },
  });
  assert.equal(fixture.state.history.length, 1);
  assert.equal(fixture.state.history[0].is_deleted, false);
});

test("restoring a row onto an occupied effective date returns a conflict without changing either row", async () => {
  const deletedRow = { ...activeHistory[0], is_deleted: true };
  const activeRow = { ...activeHistory[0], jobcode: "AN2", salary: 80000 };
  const fixture = setup({
    role: "admin",
    rights: ["delete_job_history"],
    history: [deletedRow, activeRow],
    rpcError: { code: "23505", message: "duplicate active date" },
  });
  const response = await call(fixture, entryPath, "POST");
  assert.equal(response.status, 409);
  assert.deepEqual(fixture.state.history, [deletedRow, activeRow]);
});

test("restoring Job History requires a manager role even with the delete right", async () => {
  const fixture = setup({
    role: "user",
    rights: ["delete_job_history"],
    history: [{ ...activeHistory[0], is_deleted: true }],
  });
  const response = await call(fixture, entryPath, "POST");
  assert.equal(response.status, 403);
  assert.equal(fixture.state.rpcCalls.length, 0);
});

test("missing action rights deny writes before any RPC", async () => {
  for (const [method, filename, rights, body] of [
    ["POST", collectionPath, [], { jobcode: "AN1", effdate: "2024-01-01", salary: 72000, deptcode: "HR" }],
    ["PATCH", entryPath, [], { salary: 73000 }],
    ["DELETE", entryPath, [], undefined],
    ["POST", entryPath, [], undefined],
  ]) {
    const fixture = setup({ rights, history: activeHistory });
    const response = await call(fixture, filename, method, { body });
    assert.equal(response.status, 403);
    assert.equal(fixture.state.rpcCalls.length, 0);
  }
});
