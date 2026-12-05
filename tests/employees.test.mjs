import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const routePath = path.join(process.cwd(), "app/api/employees/route.ts");
const employeeDetailRoutePath = path.join(process.cwd(), "app/api/employees/[empno]/route.ts");
const employeeProfileRoutePath = path.join(process.cwd(), "app/api/employees/[empno]/profile/route.ts");
const employeeValidationPath = path.join(process.cwd(), "lib/employee-validation.ts");

function setup({ rights = [], role = "user", signedIn = true, blocked = false, active = true, employeeError = null, writeError = null, employeeRows = null } = {}) {
  const employees = employeeRows ?? [
    { empno: "E001", firstname: "Alice", lastname: "Example", gender: "F", birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: null, is_deleted: false, stamp: "ADD Alice 2026-01-01", salary: 80000 },
    { empno: "E002", firstname: "Bob", lastname: "Archive", gender: "M", birthdate: "1985-02-02", hiredate: "2018-02-01", sepdate: "2024-06-30", is_deleted: true, stamp: "DELETE Admin 2026-01-02", salary: 90000 },
    { empno: "E003", firstname: null, lastname: "History", gender: "F", birthdate: "1995-03-03", hiredate: "2022-03-01", sepdate: null, is_deleted: false, stamp: "ADD Admin 2026-01-03", salary: 70000 },
  ];
  const positions = [
    { empno: "E001", jobcode: "DEV", jobdesc: "Developer", effdate: "2020-01-01", deptcode: "IT", deptname: "Information Tech" },
    { empno: "E002", jobcode: "OLD", jobdesc: "Former Job", effdate: "2018-02-01", deptcode: "HR", deptname: "Human Resources" },
  ];
  const jobhistory = [
    { empno: "E001", jobcode: "DEV", effdate: "2020-01-01", is_deleted: false },
    { empno: "E002", jobcode: "OLD", effdate: "2018-02-01", is_deleted: true },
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
  };
  const queries = [];
  const mutations = [];

  function client(isSession) {
    return {
      auth: { getUser: async () => ({ data: { user: signedIn ? { id: "u1", email: "user@example.com" } : null }, error: null }) },
      from(table) {
        let fields = null;
        let one = false;
        let mode = null;
        let change = null;
        const filters = [];
        const query = {
          select(value) {
            fields = value.split(",").map((field) => field.trim());
            if (table === "employee") {
              if (mode) {
                assert.equal(isSession, true, "Employee writes must use the authenticated session client.");
                assert.ok(!fields.some((field) => ["birthdate", "salary", "stamp", "is_deleted"].includes(field)), "Mutation responses must omit private and audit fields.");
              } else {
                assert.equal(isSession, false, "Employee reads must use the server-only client after app authorization.");
                queries.push({ table, fields });
              }
            }
            return query;
          },
          eq(key, value) {
            assert.ok(!(table === "employee" && mode && key === "is_deleted"), "Employee writes cannot filter on hidden Status/Stamp columns.");
            filters.push((row) => row[key] === value);
            return query;
          },
          is(key, value) { filters.push((row) => row[key] === value); return query; },
          in(key, values) { filters.push((row) => values.includes(row[key])); return query; },
          order(key, { ascending = true } = {}) {
            query.sort = (left, right) => (left[key] < right[key] ? -1 : left[key] > right[key] ? 1 : 0) * (ascending ? 1 : -1);
            return query;
          },
          insert(value) { mode = "insert"; change = value; return query; },
          update(value) { mode = "update"; change = value; return query; },
          maybeSingle() { one = true; return query; },
          single() { one = true; return query; },
          then(resolve, reject) {
            if (table === "employee" && employeeError && !mode) return Promise.resolve({ data: null, error: employeeError }).then(resolve, reject);
            if (table === "employee" && mode && writeError) return Promise.resolve({ data: null, error: writeError }).then(resolve, reject);
            let rows = (tables[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
            if (query.sort) rows = rows.toSorted(query.sort);
            if (mode) {
              assert.equal(isSession, true, "Employee mutations must use the authenticated session client.");
              if (mode === "insert") {
                if (employees.some((row) => row.empno === change.empno)) {
                  return Promise.resolve({ data: null, error: { code: "23505", message: "duplicate Employee number" } }).then(resolve, reject);
                }
                rows = [{ ...change, is_deleted: false, stamp: "ADD test" }];
                employees.push(rows[0]);
              } else {
                rows.forEach((row) => Object.assign(row, change, {
                  stamp: change.is_deleted === true ? "DELETE test" : change.is_deleted === false ? "RESTORE test" : "EDIT test",
                }));
              }
              mutations.push({ mode, change: { ...change }, isSession });
            }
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

  return { load, queries, employees, jobhistory, mutations };
}

async function get(fixture, query = "") {
  assert.ok(fs.existsSync(routePath), "Employee list GET route is not implemented yet.");
  const response = await fixture.load(routePath).GET(new Request(`http://localhost/api/employees${query}`));
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

async function employeeCall(fixture, method, { empno, body, raw } = {}) {
  const collectionPost = method === "POST" && empno === undefined;
  const pathName = collectionPost ? routePath : employeeDetailRoutePath;
  assert.ok(fs.existsSync(pathName), collectionPost ? "Employee create route is not implemented yet." : "Employee detail/edit route is not implemented yet.");
  const handler = fixture.load(pathName)[method];
  assert.equal(typeof handler, "function", `Employee ${method} handler is not implemented yet.`);
  const suffix = collectionPost ? "" : `/${encodeURIComponent(empno ?? "")}`;
  const request = new Request(`http://localhost/api/employees${suffix}`, {
    method,
    ...(body !== undefined || raw !== undefined ? { body: raw ?? JSON.stringify(body), headers: { "Content-Type": "application/json" } } : {}),
  });
  const response = collectionPost
    ? await handler(request)
    : await handler(request, { params: Promise.resolve({ empno }) });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

async function employeeProfileCall(fixture, empno) {
  assert.ok(fs.existsSync(employeeProfileRoutePath), "Employee profile endpoint is not implemented yet.");
  const response = await fixture.load(employeeProfileRoutePath).GET(
    new Request(`http://localhost/api/employees/${encodeURIComponent(empno)}/profile`),
    { params: Promise.resolve({ empno }) },
  );
  assert.equal(response.headers.get("cache-control"), "no-store");
  return { status: response.status, body: await response.json() };
}

test("history-only Employee lists hide separated records and Admin status distinguishes them", async () => {
  const employeeRows = [
    { empno: "E001", firstname: "Alice", lastname: "Active", sepdate: null, is_deleted: false, stamp: "ADD" },
    { empno: "E002", firstname: "Bob", lastname: "Inactive", sepdate: "2024-06-30", is_deleted: true, stamp: "DELETE" },
    { empno: "E004", firstname: "Casey", lastname: "Separated", sepdate: "2025-01-31", is_deleted: false, stamp: "EDIT" },
  ];
  const viewer = await get(setup({ rights: ["view_job_history"], employeeRows }));
  assert.deepEqual(viewer.body.employees.map((employee) => employee.empno), ["E001"]);
  assert.ok(!JSON.stringify(viewer.body).match(/sepdate|Separated|Inactive/i));

  const admin = await get(setup({ role: "admin", rights: ["delete_employee"], employeeRows }), "?status=all");
  assert.deepEqual(admin.body.employees.map(({ empno, is_deleted, sepdate }) => ({ empno, status: is_deleted ? "Inactive" : sepdate ? "Separated" : "Active" })), [
    { empno: "E001", status: "Active" },
    { empno: "E002", status: "Inactive" },
    { empno: "E004", status: "Separated" },
  ]);
});

test("profile gives a history-only viewer minimal identity and no status or personal fields", async () => {
  const result = await employeeProfileCall(setup({ rights: ["view_job_history"] }), "E001");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.profile, { empno: "E001", firstname: "Alice", lastname: "Example" });
  assert.equal(result.body.permissions.history.view, true);
  assert.ok(!JSON.stringify(result.body).match(/birthdate|hiredate|sepdate|is_deleted|stamp|salary/i));
});

test("profile shows the current assignment to an Employee editor without fetching Job History", async () => {
  const result = await employeeProfileCall(setup({ rights: ["edit_employee"] }), "E001");
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.currentAssignment, {
    jobcode: "DEV",
    jobdesc: "Developer",
    effdate: "2020-01-01",
    deptcode: "IT",
    deptname: "Information Tech",
  });
  assert.equal(result.body.permissions.history.view, false);
  assert.ok(!JSON.stringify(result.body).match(/salary|stamp/i));
});

test("non-admin profiles cannot expose separated or inactive employees", async () => {
  const employeeRows = [
    { empno: "E002", firstname: "Bob", lastname: "Archive", sepdate: "2024-06-30", is_deleted: true },
    { empno: "E004", firstname: "Casey", lastname: "Separated", sepdate: "2025-01-31", is_deleted: false },
  ];
  for (const empno of ["E002", "E004"]) {
    const result = await employeeProfileCall(setup({ rights: ["view_job_history"], employeeRows }), empno);
    assert.equal(result.status, 404);
    assert.deepEqual(result.body, { error: "Employee profile not found." });
  }
});

test("Admin profile labels inactive and separated records; birth date still requires edit_employee", async () => {
  const employeeRows = [
    { empno: "E002", firstname: "Bob", lastname: "Archive", gender: "M", birthdate: "1985-02-02", hiredate: "2018-02-01", sepdate: "2024-06-30", is_deleted: true },
    { empno: "E004", firstname: "Casey", lastname: "Separated", gender: "F", birthdate: "1990-03-03", hiredate: "2020-03-01", sepdate: "2025-01-31", is_deleted: false },
  ];
  const admin = setup({ role: "admin", rights: ["delete_employee", "add_job_history", "edit_job_history"], employeeRows });
  const inactive = await employeeProfileCall(admin, "E002");
  const separated = await employeeProfileCall(admin, "E004");
  assert.equal(inactive.body.profile.status, "Inactive");
  assert.equal(separated.body.profile.status, "Separated");
  assert.equal(separated.body.profile.sepdate, "2025-01-31");
  assert.equal(separated.body.permissions.history.add, true);
  assert.equal(separated.body.permissions.history.edit, true);
  assert.ok(!JSON.stringify(separated.body).match(/birthdate|gender|hiredate/i));
});

test("active Employee access requires one of the HR record rights and omits sensitive and audit fields", async () => {
  const fixture = setup({ rights: ["add_employee"] });
  const result = await get(fixture);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employees, [
    { empno: "E001", firstname: "Alice", lastname: "Example", currentJob: "Developer", department: "Information Tech" },
    { empno: "E003", firstname: null, lastname: "History", currentJob: null, department: null },
  ]);
  assert.deepEqual(result.body.permissions, { add: true, edit: false, delete: false, canRestore: false, canViewMetadata: false, canViewDeleted: false, canAccessJobHistory: false });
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

test("Employee rows expose Job History navigation only when the viewer has a history right", async () => {
  for (const right of ["view_job_history", "add_job_history", "edit_job_history", "delete_job_history"]) {
    const result = await get(setup({ rights: [right] }));
    assert.equal(result.status, 200);
    assert.equal(result.body.permissions.canAccessJobHistory, true);
  }
  const noHistoryRight = await get(setup({ rights: ["add_employee"] }));
  assert.equal(noHistoryRight.body.permissions.canAccessJobHistory, false);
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
    assert.deepEqual(result.body.permissions, { add: false, edit: false, delete: true, canRestore: true, canViewMetadata: true, canViewDeleted: true, canAccessJobHistory: false });
  }
  for (const options of [{ role: "user", rights: ["delete_employee"] }, { role: "admin", rights: ["add_employee"] }]) {
    for (const status of ["inactive", "all"]) assert.equal((await get(setup(options), `?status=${status}`)).status, 403);
  }
  const limitedManager = await get(setup({ role: "admin", rights: ["add_employee"] }));
  assert.equal(limitedManager.status, 200);
  assert.deepEqual(limitedManager.body.permissions, { add: true, edit: false, delete: false, canRestore: false, canViewMetadata: false, canViewDeleted: false, canAccessJobHistory: false });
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
  const employees = [{ empno: "E001", firstname: null, lastname: "Example", currentJob: "Developer", department: "Information Tech", sepdate: "2025-01-31", is_deleted: true, stamp: "private audit stamp" }];
  const user = renderToStaticMarkup(React.createElement(EmployeeTable, { employees, canViewMetadata: false }));
  assert.doesNotMatch(user, /Status|Stamp|private audit stamp|Inactive/);
  assert.match(user, /href="\/employees\/E001"/);
  assert.match(user, />Profile</);
  assert.doesNotMatch(user, /aria-label="Edit E001"/);
  const manager = renderToStaticMarkup(React.createElement(EmployeeTable, { employees, canViewMetadata: true }));
  assert.match(manager, />Example</);
  assert.doesNotMatch(manager, />null Example</);
  assert.match(manager, /Status/);
  assert.match(manager, /Stamp/);
  assert.match(manager, /private audit stamp/);
  const separated = renderToStaticMarkup(React.createElement(EmployeeTable, {
    employees: [{ ...employees[0], is_deleted: false }],
    canViewMetadata: true,
  }));
  assert.match(separated, />Separated</);
  const activeEditor = renderToStaticMarkup(React.createElement(EmployeeTable, {
    employees: [{ ...employees[0], is_deleted: false }],
    canViewMetadata: false,
    canEdit: true,
    onEdit: () => {},
  }));
  assert.match(activeEditor, /aria-label="Edit E001"/);
  const archiver = renderToStaticMarkup(React.createElement(EmployeeTable, {
    employees: [{ ...employees[0], is_deleted: false }],
    canViewMetadata: false,
    canDelete: true,
    onArchive: () => {},
  }));
  assert.match(archiver, /aria-label="Archive E001"/);
  const restorer = renderToStaticMarkup(React.createElement(EmployeeTable, {
    employees,
    canViewMetadata: true,
    canRestore: true,
    onRestore: () => {},
  }));
  assert.match(restorer, /aria-label="Restore E001"/);
});

test("Employee validator applies field lengths, nullable dates, and separation ordering", () => {
  assert.ok(fs.existsSync(employeeValidationPath), "Employee input validator is not implemented yet.");
  const { validateEmployeeInput } = setup().load(employeeValidationPath);
  const valid = validateEmployeeInput({
    empno: " E004 ", firstname: " Ada ", lastname: "Lovelace", gender: "F",
    birthdate: "1990-02-28", hiredate: "2020-01-01", sepdate: "2024-06-30",
  });
  assert.deepEqual(valid, {
    ok: true,
    value: {
      empno: "E004", firstname: "Ada", lastname: "Lovelace", gender: "F",
      birthdate: "1990-02-28", hiredate: "2020-01-01", sepdate: "2024-06-30",
    },
  });
  assert.deepEqual(validateEmployeeInput({
    empno: "E005", firstname: "No", lastname: "Dates", gender: "",
    birthdate: "", hiredate: "", sepdate: "",
  }), {
    ok: true,
    value: {
      empno: "E005", firstname: "No", lastname: "Dates", gender: null,
      birthdate: null, hiredate: null, sepdate: null,
    },
  });
  for (const input of [
    { empno: "E006", firstname: "A", lastname: "B", gender: "X", birthdate: "", hiredate: "", sepdate: "" },
    { empno: "E006", firstname: "A", lastname: "B", gender: "F", birthdate: "2024-02-30", hiredate: "", sepdate: "" },
    { empno: "E006", firstname: "A", lastname: "B", gender: "F", birthdate: "", hiredate: "2024-02-31", sepdate: "" },
    { empno: "E006", firstname: "A", lastname: "B", gender: "F", birthdate: "", hiredate: "2020-01-01", sepdate: "2019-12-31" },
    { empno: "E006", firstname: "A", lastname: "B", gender: "F", birthdate: "", hiredate: "", sepdate: "2020-01-01" },
    { empno: "E006", firstname: "A".repeat(16), lastname: "B", gender: "F", birthdate: "", hiredate: "", sepdate: "" },
    { empno: "E006", firstname: "A", lastname: "B".repeat(16), gender: "F", birthdate: "", hiredate: "", sepdate: "" },
    { empno: "E006", firstname: "A", lastname: "B", gender: "F", birthdate: "", hiredate: "", sepdate: "", is_deleted: true },
  ]) assert.equal(validateEmployeeInput(input).ok, false);
  assert.equal(validateEmployeeInput({ empno: "E00001", firstname: "A", lastname: "B", gender: "F" }).ok, false);

  const validEdit = validateEmployeeInput({
    firstname: "Ada", lastname: "Lovelace", gender: "F", birthdate: "", hiredate: "2020-01-01", sepdate: "",
  }, true);
  assert.deepEqual(validEdit, {
    ok: true,
    value: { firstname: "Ada", lastname: "Lovelace", gender: "F", birthdate: null, hiredate: "2020-01-01", sepdate: null },
  });
  assert.equal(validateEmployeeInput({ empno: "E004", firstname: "Ada", lastname: "Lovelace", gender: "F" }, true).ok, false);
});

test("Employee create/edit require their own action rights before reads or writes", async () => {
  const createBody = { empno: "E004", firstname: "Jamie", lastname: "Example", gender: "F", birthdate: "1990-04-01", hiredate: "2020-01-01", sepdate: null };
  for (const options of [{ rights: [] }, { rights: ["edit_employee"] }]) {
    const fixture = setup(options);
    assert.equal((await employeeCall(fixture, "POST", { body: createBody })).status, 403);
    assert.equal(fixture.mutations.length, 0);
  }
  for (const options of [{ rights: [] }, { rights: ["add_employee"] }]) {
    const fixture = setup(options);
    assert.equal((await employeeCall(fixture, "GET", { empno: "E001" })).status, 403);
    assert.equal((await employeeCall(fixture, "PATCH", { empno: "E001", body: { firstname: "Changed", lastname: "Name" } })).status, 403);
    assert.equal(fixture.queries.length, 0);
    assert.equal(fixture.mutations.length, 0);
  }
});

test("unauthenticated, pending and blocked accounts cannot create, read edit details or patch Employees", async () => {
  for (const options of [{ signedIn: false }, { active: false }, { blocked: true }]) {
    const fixture = setup({ rights: ["add_employee", "edit_employee"], ...options });
    const expected = options.signedIn === false ? 401 : 403;
    assert.equal((await employeeCall(fixture, "POST", { body: { empno: "E004", firstname: "Jamie", lastname: "Example" } })).status, expected);
    assert.equal((await employeeCall(fixture, "GET", { empno: "E001" })).status, expected);
    assert.equal((await employeeCall(fixture, "PATCH", { empno: "E001", body: { firstname: "Jamie", lastname: "Example" } })).status, expected);
    assert.equal(fixture.queries.length, 0);
    assert.equal(fixture.mutations.length, 0);
  }
});

test("Employee create writes through the authenticated session and returns no private fields", async () => {
  const fixture = setup({ rights: ["add_employee"] });
  const result = await employeeCall(fixture, "POST", {
    body: { empno: " E004 ", firstname: " Jamie ", lastname: "Example", gender: "F", birthdate: "1990-04-01", hiredate: "2020-01-01", sepdate: null },
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.employee, { empno: "E004", firstname: "Jamie", lastname: "Example" });
  assert.deepEqual(fixture.mutations, [{ mode: "insert", change: {
    empno: "E004", firstname: "Jamie", lastname: "Example", gender: "F", birthdate: "1990-04-01", hiredate: "2020-01-01", sepdate: null,
  }, isSession: true }]);
  assert.doesNotMatch(JSON.stringify(result.body), /birthdate|salary|stamp|is_deleted/);
});

test("Employee create rejects malformed JSON, invalid dates and status/audit fields", async () => {
  const fixture = setup({ rights: ["add_employee"] });
  assert.equal((await employeeCall(fixture, "POST", { raw: "{" })).status, 400);
  for (const body of [
    { empno: "E004", firstname: "Jamie", lastname: "Example", birthdate: "2024-02-30" },
    { empno: "E004", firstname: "Jamie", lastname: "Example", hiredate: "2022-01-01", sepdate: "2021-12-31" },
    { empno: "E004", firstname: "Jamie", lastname: "Example", is_deleted: true },
    { empno: "E004", firstname: "Jamie", lastname: "Example", stamp: "FORGED" },
  ]) assert.equal((await employeeCall(fixture, "POST", { body })).status, 400);
  assert.equal(fixture.mutations.length, 0);
});

test("Employee API rejects duplicate and malformed identifiers without changing rows", async () => {
  const creator = setup({ rights: ["add_employee"] });
  const duplicate = await employeeCall(creator, "POST", {
    body: { empno: "E001", firstname: "Duplicate", lastname: "Example", gender: "F" },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(creator.mutations.length, 0);

  const editor = setup({ role: "admin", rights: ["edit_employee", "delete_employee"] });
  assert.equal((await employeeCall(editor, "GET", { empno: "E00001" })).status, 400);
  assert.equal((await employeeCall(editor, "PATCH", { empno: "E00001", body: { firstname: "Invalid", lastname: "Key" } })).status, 400);
  assert.equal((await employeeCall(editor, "GET", { empno: "E002" })).status, 404);
  assert.equal((await employeeCall(editor, "PATCH", { empno: "E002", body: { firstname: "No", lastname: "Edit" } })).status, 404);
  assert.equal(editor.mutations.length, 0);
});

test("Employee edit details require edit_employee and expose only fields needed by that form", async () => {
  const denied = setup({ rights: ["add_employee"] });
  assert.equal((await employeeCall(denied, "GET", { empno: "E001" })).status, 403);
  assert.equal(denied.queries.length, 0);

  const fixture = setup({ rights: ["edit_employee"] });
  const result = await employeeCall(fixture, "GET", { empno: "E001" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employee, {
    empno: "E001", firstname: "Alice", lastname: "Example", gender: "F",
    birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: null,
  });
  assert.ok(!JSON.stringify(result.body).match(/salary|stamp|is_deleted/i));

  const inactive = setup({ role: "admin", rights: ["edit_employee", "delete_employee"] });
  assert.equal((await employeeCall(inactive, "GET", { empno: "E002" })).status, 404);
});

test("Employee edit rejects identifier changes and validates dates before session update", async () => {
  const fixture = setup({ rights: ["edit_employee"] });
  for (const body of [
    { empno: "E002", firstname: "Alice", lastname: "Example" },
    { firstname: "Alice", lastname: "Example", birthdate: "2024-02-30" },
    { firstname: "Alice", lastname: "Example", hiredate: "2022-01-01", sepdate: "2021-12-31" },
    { firstname: "Alice", lastname: "Example", is_deleted: true },
    { firstname: "Alice", lastname: "Example", stamp: "FORGED" },
  ]) {
    assert.equal((await employeeCall(fixture, "PATCH", { empno: "E001", body })).status, 400);
  }
  assert.equal(fixture.mutations.length, 0);

  const result = await employeeCall(fixture, "PATCH", {
    empno: "E001",
    body: { firstname: "Alice", lastname: "Example", gender: "F", birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: "2024-06-30" },
  });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employee, { empno: "E001", firstname: "Alice", lastname: "Example" });
  assert.equal(fixture.employees.find((row) => row.empno === "E001").empno, "E001");
  assert.deepEqual(fixture.mutations.at(-1), {
    mode: "update", change: { firstname: "Alice", lastname: "Example", gender: "F", birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: "2024-06-30" }, isSession: true,
  });
  assert.doesNotMatch(JSON.stringify(result.body), /birthdate|salary|stamp|is_deleted/i);
});

test("Employee edit race returns a neutral conflict without exposing inactive status", async () => {
  const fixture = setup({ rights: ["edit_employee"], writeError: { code: "55000", message: "private inactive Employee details" } });
  const result = await employeeCall(fixture, "PATCH", {
    empno: "E001",
    body: { firstname: "Alice", lastname: "Example", gender: "F", birthdate: "1990-01-01", hiredate: "2020-01-01", sepdate: null },
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, "Employee changed before it could be saved. Reload and try again.");
  assert.doesNotMatch(JSON.stringify(result.body), /inactive|is_deleted|stamp|private/i);
  assert.equal(fixture.mutations.length, 0);
});

test("Employee archive requires delete_employee and changes only the soft-delete flag", async () => {
  const denied = setup({ rights: ["edit_employee"] });
  assert.equal((await employeeCall(denied, "DELETE", { empno: "E003" })).status, 403);
  assert.equal(denied.mutations.length, 0);

  const fixture = setup({ rights: ["delete_employee"] });
  const result = await employeeCall(fixture, "DELETE", { empno: "E003" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employee, { empno: "E003" });
  assert.equal(fixture.employees.find((row) => row.empno === "E003").is_deleted, true);
  assert.equal(fixture.employees.find((row) => row.empno === "E003").sepdate, null);
  assert.deepEqual(fixture.jobhistory, [
    { empno: "E001", jobcode: "DEV", effdate: "2020-01-01", is_deleted: false },
    { empno: "E002", jobcode: "OLD", effdate: "2018-02-01", is_deleted: true },
  ]);
  assert.deepEqual(fixture.mutations, [{ mode: "update", change: { is_deleted: true }, isSession: true }]);
  assert.doesNotMatch(JSON.stringify(result.body), /status|stamp|is_deleted|salary/i);
  assert.ok(!(await get(fixture)).body.employees.some((row) => row.empno === "E003"));

  const admin = setup({ role: "admin", rights: ["delete_employee"] });
  assert.equal((await employeeCall(admin, "DELETE", { empno: "E003" })).status, 200);
  const archived = (await get(admin, "?status=all")).body.employees.find((row) => row.empno === "E003");
  assert.equal(archived.is_deleted, true);
  assert.equal(archived.stamp, "DELETE test");
});

test("Employee archive maps active-child conflicts to a generic 409", async () => {
  const fixture = setup({
    rights: ["delete_employee"],
    writeError: { code: "P0001", message: "Cannot delete employee row: active related records still exist." },
  });
  const result = await employeeCall(fixture, "DELETE", { empno: "E001" });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, "This record cannot be deleted while active related records exist.");
  assert.doesNotMatch(JSON.stringify(result.body), /Z0266|jobhistory|salary|employee row/i);
  assert.equal(fixture.mutations.length, 0);
});

test("only Admin/Superadmin with delete_employee can restore and it preserves separation/history", async () => {
  for (const role of ["user", "admin"]) {
    const rights = role === "user" ? ["delete_employee"] : ["edit_employee"];
    const denied = setup({ role, rights });
    assert.equal((await employeeCall(denied, "POST", { empno: "E002" })).status, 403);
    assert.equal(denied.mutations.length, 0);
  }

  const fixture = setup({ role: "admin", rights: ["delete_employee"] });
  const historyBefore = structuredClone(fixture.jobhistory);
  const result = await employeeCall(fixture, "POST", { empno: "E002" });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.employee, { empno: "E002" });
  assert.equal(fixture.employees.find((row) => row.empno === "E002").is_deleted, false);
  assert.equal(fixture.employees.find((row) => row.empno === "E002").sepdate, "2024-06-30");
  assert.deepEqual(fixture.jobhistory, historyBefore);
  assert.deepEqual(fixture.mutations, [{ mode: "update", change: { is_deleted: false }, isSession: true }]);
  assert.doesNotMatch(JSON.stringify(result.body), /status|stamp|is_deleted|salary/i);

  const refreshed = await get(fixture, "?status=all");
  const restored = refreshed.body.employees.find((row) => row.empno === "E002");
  assert.ok(restored);
  assert.equal(restored.is_deleted, false);
  assert.equal(restored.sepdate, "2024-06-30");
  assert.equal(restored.stamp, "RESTORE test");
});

test("restoring an already active Employee returns a neutral conflict", async () => {
  const fixture = setup({ role: "admin", rights: ["delete_employee"] });
  const result = await employeeCall(fixture, "POST", { empno: "E001" });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, "Employee could not be restored. Reload the list and try again.");
  assert.doesNotMatch(JSON.stringify(result.body), /inactive|status|is_deleted|stamp|private/i);
  assert.equal(fixture.mutations.length, 0);
});
