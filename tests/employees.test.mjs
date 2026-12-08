import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const routePath = path.join(process.cwd(), "app/api/employees/route.ts");

function setup({ rights = [], role = "user", signedIn = true, blocked = false, active = true, employeeError = null } = {}) {
  const employees = [
    { empno: "E001", firstname: "Alice", lastname: "Example", gender: "F", birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: null, is_deleted: false, stamp: "ADD Alice 2026-01-01", salary: 80000 },
    { empno: "E002", firstname: "Bob", lastname: "Archive", gender: "M", birthdate: "1985-02-02", hiredate: "2018-02-01", sepdate: null, is_deleted: true, stamp: "DELETE Admin 2026-01-02", salary: 90000 },
    { empno: "E003", firstname: null, lastname: "History", gender: "F", birthdate: "1995-03-03", hiredate: "2022-03-01", sepdate: null, is_deleted: false, stamp: "ADD Admin 2026-01-03", salary: 70000 },
  ];
  const positions = [
    { empno: "E001", jobcode: "DEV", jobdesc: "Developer", deptcode: "IT", deptname: "Information Tech" },
    { empno: "E002", jobcode: "OLD", jobdesc: "Former Job", deptcode: "HR", deptname: "Human Resources" },
  ];
  const rightRows = rights.map((right_code, index) => ({ right_id: index + 1, right_code, is_active: true }));
  const tables = {
    app_user: [{ id: "u1", email: "user@example.com", role_id: 1, account_status: active ? "active" : "pending", is_blocked: blocked }],
    app_role: [{ role_id: 1, role_code: role }],
    role_permission: rightRows.map(({ right_id }) => ({ role_id: 1, right_id })),
    user_permission: [],
    rights_catalog: rightRows,
    employee: employees,
    employee_current_position: positions,
    jobhistory: [
      { empno: "E001", jobcode: "DEV", effdate: "2023-01-01", deptcode: "IT", salary: 80000, is_deleted: false, stamp: "private" },
      { empno: "E001", jobcode: "OLD", effdate: "2022-01-01", deptcode: "IT", salary: 50000, is_deleted: true, stamp: "private" },
    ],
  };
  const queries = [];
  const calls = [];

  function client(isSession) {
    return {
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: "u1", email: "user@example.com" } : null }, error: null }) },
      async rpc(name, params) {
        assert.equal(isSession, true);
        calls.push({ name, params });
        return { error: null };
      },
      from(table) {
        let fields = null;
        let one = false;
        const filters = [];
        const query = {
          select(value) {
            fields = value.split(",").map((field) => field.trim());
            if (table === "employee") {
              assert.equal(isSession, false, "Employee list reads must use the server-only client after app authorization.");
              queries.push({ table, fields });
            }
            return query;
          },
          eq(key, value) { filters.push((row) => row[key] === value); return query; },
          in(key, values) { filters.push((row) => values.includes(row[key])); return query; },
          order(key, { ascending = true } = {}) {
            query.sort = (left, right) => (left[key] < right[key] ? -1 : left[key] > right[key] ? 1 : 0) * (ascending ? 1 : -1);
            return query;
          },
          maybeSingle() { one = true; return query; },
          then(resolve, reject) {
            if (table === "employee" && employeeError) return Promise.resolve({ data: null, error: employeeError }).then(resolve, reject);
            let rows = (tables[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
            if (query.sort) rows = rows.toSorted(query.sort);
            if (fields) rows = rows.map((row) => Object.fromEntries(fields.map((field) => [field, row[field]])));
            return Promise.resolve({ data: one ? rows[0] ?? null : rows, error: null }).then(resolve, reject);
          },
        };
        return query;
      },
    };
  }

  const cache = new Map();
  function load(filename) {
    filename = path.resolve(filename);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loadedModule = { exports: {} };
    cache.set(filename, loadedModule);
    const compiled = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const nativeRequire = createRequire(filename);
    const localRequire = (id) => {
      if (id === "next/server") return { NextResponse: { json: (body, init) => Response.json(body, init) } };
      if (id.endsWith(".module.css")) return new Proxy({}, { get: (_target, key) => String(key) });
      if (id === "@/lib/supabase/server") return { createClient: async () => client(true) };
      if (id === "@/lib/supabase/admin") return { createAdminClient: () => client(false) };
      if (id.startsWith("@/")) return load(path.join(process.cwd(), id.slice(2) + ".ts"));
      return nativeRequire(id);
    };
    vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename })(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }

  return { load, queries, employees, calls };
}

async function get(fixture, query = "") {
  assert.ok(fs.existsSync(routePath), "Employee list GET route is not implemented yet.");
  const response = await fixture.load(routePath).GET(new Request(`http://localhost/api/employees${query}`));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

test("active Employee access requires one of the HR record rights and omits sensitive and audit fields", async () => {
  const fixture = setup({ rights: ["add_employee"] });
  const result = await get(fixture);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employees, [
    { empno: "E001", firstname: "Alice", lastname: "Example", currentJob: "Developer", department: "Information Tech" },
    { empno: "E003", firstname: null, lastname: "History", currentJob: null, department: null },
  ]);
  assert.deepEqual(result.body.permissions, { canViewMetadata: false, canViewDeleted: false, add: true, edit: false, archive: false, history: false });
  assert.deepEqual(fixture.queries[0].fields, ["empno", "firstname", "lastname"]);
  assert.ok(!JSON.stringify(result.body).match(/birthdate|salary|stamp|is_deleted/i));
});

test("search matches employee number and full name, while gender filtering stays server-side", async () => {
  const fixture = setup({ rights: ["edit_employee"] });
  assert.deepEqual((await get(fixture, "?q=e001")).body.employees.map((row) => row.empno), ["E001"]);
  assert.deepEqual((await get(fixture, "?q=null")).body.employees, []);
  assert.deepEqual((await get(fixture, "?q=history")).body.employees.map((row) => row.empno), ["E003"]);
  assert.deepEqual((await get(fixture, "?q=alice%20example&gender=F")).body.employees.map((row) => row.empno), ["E001"]);
  assert.deepEqual((await get(fixture, "?q=alice%20example&gender=M")).body.employees, []);
});

test("all Employee action rights allow active rows, but no Employee right is denied before row queries", async () => {
  for (const right of ["add_employee", "edit_employee", "delete_employee"]) {
    assert.equal((await get(setup({ rights: [right] }))).status, 200);
  }
  const fixture = setup({ rights: ["add_product"] });
  const result = await get(fixture);
  assert.equal(result.status, 403);
  assert.equal(fixture.queries.length, 0);
});

test("inactive rows and Status/Stamp require an Admin or Superadmin with delete_employee", async () => {
  for (const role of ["admin", "superadmin"]) {
    const fixture = setup({ role, rights: ["delete_employee"] });
    const inactive = await get(fixture, "?status=inactive");
    assert.deepEqual(inactive.body.employees.map((row) => row.empno), ["E002"]);
    const result = await get(fixture, "?status=all");
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.employees.map((row) => row.empno), ["E001", "E002", "E003"]);
    assert.equal(result.body.employees[1].is_deleted, true);
    assert.equal(result.body.employees[1].stamp, "DELETE Admin 2026-01-02");
    assert.ok(!JSON.stringify(result.body).match(/birthdate|salary/i));
    assert.deepEqual(result.body.permissions, { canViewMetadata: true, canViewDeleted: true, add: false, edit: false, archive: true, history: false });
  }
  for (const options of [{ role: "user", rights: ["delete_employee"] }, { role: "admin", rights: ["add_employee"] }]) {
    for (const status of ["inactive", "all"]) assert.equal((await get(setup(options), `?status=${status}`)).status, 403);
  }
  const limitedManager = await get(setup({ role: "admin", rights: ["add_employee"] }));
  assert.equal(limitedManager.status, 200);
  assert.deepEqual(limitedManager.body.permissions, { canViewMetadata: false, canViewDeleted: false, add: true, edit: false, archive: false, history: false });
  assert.ok(limitedManager.body.employees.every((row) => !("stamp" in row) && !("is_deleted" in row)));
});

test("unauthenticated, pending and blocked accounts cannot read Employee rows", async () => {
  for (const options of [{ signedIn: false }, { active: false }, { blocked: true }]) {
    const fixture = setup({ rights: ["add_employee"], ...options });
    const result = await get(fixture);
    assert.equal(result.status, options.signedIn === false ? 401 : 403);
    assert.equal(fixture.queries.length, 0);
  }
});

test("unsupported and repeated Employee filters are rejected", async () => {
  const fixture = setup({ rights: ["add_employee"] });
  for (const query of ["?status=unknown", "?gender=X", "?other=1", "?q=a&q=b", "?status=active&status=all", `?q=${"x".repeat(101)}`]) {
    assert.equal((await get(fixture, query)).status, 400);
  }
});

test("Employee database errors are mapped to a safe setup response", async () => {
  const logs = [];
  const originalError = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  let result;
  try {
    result = await get(setup({ rights: ["add_employee"], employeeError: { code: "PGRST205", message: "private table detail" } }));
  } finally {
    console.error = originalError;
  }
  assert.equal(result.status, 503);
  assert.doesNotMatch(JSON.stringify(result.body), /private table detail/);
  assert.doesNotMatch(logs.join(" "), /private table detail/);
});

test("Employee table hides Status and Stamp unless the server grants metadata access", () => {
  const fixture = setup();
  const tablePath = path.join(process.cwd(), "app/employees/EmployeeTable.tsx");
  assert.ok(fs.existsSync(tablePath), "Employee table component is not implemented yet.");
  const { default: EmployeeTable } = fixture.load(tablePath);
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const employees = [{ empno: "E001", firstname: null, lastname: "Example", currentJob: "Developer", department: "Information Tech", is_deleted: true, stamp: "private audit stamp" }];
  const user = renderToStaticMarkup(React.createElement(EmployeeTable, { employees, canViewMetadata: false }));
  assert.doesNotMatch(user, /Status|Stamp|private audit stamp|Inactive/);
  const manager = renderToStaticMarkup(React.createElement(EmployeeTable, { employees, canViewMetadata: true }));
  assert.match(manager, />Example</);
  assert.doesNotMatch(manager, />null Example</);
  assert.match(manager, /Status/);
  assert.match(manager, /Stamp/);
  assert.match(manager, /private audit stamp/);
});

test("employee edit lookup excludes private fields and needs Edit Employee", async () => {
  const request = new Request("http://localhost/api/employees/E001");
  const route = { params: Promise.resolve({ empno: "E001" }) };
  const pathToRoute = path.join(process.cwd(), "app/api/employees/[empno]/route.ts");
  const denied = setup({ rights: ["add_employee"] }).load(pathToRoute);
  assert.equal((await denied.GET(request, route)).status, 403);
  const allowed = setup({ rights: ["edit_employee"] }).load(pathToRoute);
  const response = await allowed.GET(request, route);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    employee: { empno: "E001", lastname: "Example", firstname: "Alice", gender: "F", hiredate: "2020-01-01", sepdate: null },
  });
});

test("Job History needs its own grant and omits archived rows and audit metadata", async () => {
  const request = new Request("http://localhost/api/employees/E001/jobs");
  const route = { params: Promise.resolve({ empno: "E001" }) };
  const pathToRoute = path.join(process.cwd(), "app/api/employees/[empno]/jobs/route.ts");
  const denied = setup({ rights: ["edit_employee"] }).load(pathToRoute);
  assert.equal((await denied.GET(request, route)).status, 403);
  const allowed = setup({ rights: ["view_job_history"] }).load(pathToRoute);
  const response = await allowed.GET(request, route);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).jobs, [
    { empno: "E001", jobcode: "DEV", effdate: "2023-01-01", salary: 80000, deptcode: "IT" },
  ]);
  assert.equal((await allowed.GET(request, { params: Promise.resolve({ empno: "E002" }) })).status, 404);
});

test("adding Job History requires its own right and keeps salary out of write-only responses", async () => {
  const pathToRoute = path.join(process.cwd(), "app/api/employees/[empno]/jobs/route.ts");
  const target = { params: Promise.resolve({ empno: "E001" }) };
  const request = (values) => new Request("http://localhost/api/employees/E001/jobs", {
    method: "POST",
    body: JSON.stringify({ jobcode: "dev", effdate: "2026-12-01", salary: "100.50", deptcode: "", ...values }),
  });
  const viewer = setup({ rights: ["view_job_history"] });
  assert.equal((await viewer.load(pathToRoute).POST(request(), target)).status, 403);
  assert.deepEqual(viewer.calls, []);

  const writer = setup({ rights: ["add_job_history"] });
  const { POST } = writer.load(pathToRoute);
  for (const values of [{ salary: "" }, { effdate: "2026-02-30" }, { salary: "1.001" }]) {
    assert.equal((await POST(request(values), target)).status, 400);
  }
  const response = await POST(request(), target);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    jobHistory: { empno: "E001", jobcode: "DEV", effdate: "2026-12-01", deptcode: null },
  });
  assert.deepEqual(writer.calls, [{
    name: "add_employee_job_history",
    params: { p_empno: "E001", p_jobcode: "DEV", p_effdate: "2026-12-01", p_salary: "100.50", p_deptcode: null },
  }]);
});
