import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const routePath = path.join(process.cwd(), "app/api/dashboard/route.ts");

function setup({ role = "user", roleRights = [], userRights = [], employeeRightsError = false, salesModuleActive } = {}) {
  const codes = [...new Set([...roleRights, ...userRights, "add_employee", "edit_employee", "delete_employee", "view_job_history"])];
  const rightIds = new Map(codes.map((code, index) => [code, index + 1]));
  const tables = {
    app_user: [{ id: "u1", email: "user@example.com", first_name: "Casey", last_name: "Example", role_id: 1, account_status: "active", is_blocked: false }],
    app_role: [{ role_id: 1, role_code: role }],
    module: [
      { module_id: 1, module_code: "customer", module_name: "Customers", description: "Customer module", is_active: true, display_order: 1 },
      ...(salesModuleActive === undefined ? [] : [
        { module_id: 4, module_code: "sales", module_name: "Sales", description: "Sales module", is_active: salesModuleActive, display_order: 4 },
      ]),
      { module_id: 5, module_code: "human_resources", module_name: "Human Resources", description: "HR module", is_active: true, display_order: 5 },
    ],
    role_permission: roleRights.map((code) => ({ role_id: 1, right_id: rightIds.get(code) })),
    user_permission: userRights.map((code) => ({ user_id: "u1", right_id: rightIds.get(code), is_deleted: false })),
    rights_catalog: codes.map((right_code) => ({
      right_id: rightIds.get(right_code),
      right_code,
      module_id: right_code.includes("employee") || right_code === "view_job_history" ? 5 : 1,
      is_active: true,
    })),
  };

  function client(isSession) {
    return {
      auth: {
        getUser: async () => ({ data: { user: isSession ? { id: "u1", email: "user@example.com" } : null }, error: null }),
        signOut: async () => ({ error: null }),
      },
      from(table) {
        const filters = [];
        let one = false;
        let sort = null;
        const query = {
          select() { return query; },
          eq(key, value) { filters.push((row) => row[key] === value); return query; },
          in(key, values) { filters.push((row) => values.includes(row[key])); return query; },
          order(key, { ascending = true } = {}) {
            sort = (left, right) => (left[key] < right[key] ? -1 : left[key] > right[key] ? 1 : 0) * (ascending ? 1 : -1);
            return query;
          },
          maybeSingle() { one = true; return query; },
          then(resolve, reject) {
            if (table === "rights_catalog" && employeeRightsError) {
              return Promise.resolve({ data: null, error: { message: "private rights query detail" } }).then(resolve, reject);
            }
            let data = (tables[table] ?? []).filter((row) => filters.every((filter) => filter(row)));
            if (sort) data = data.toSorted(sort);
            return Promise.resolve({ data: one ? data[0] ?? null : data, error: null, count: data.length }).then(resolve, reject);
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
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const nativeRequire = createRequire(filename);
    const localRequire = (id) => {
      if (id === "next/server") return { NextResponse: { json: (body, init) => Response.json(body, init) } };
      if (id === "@/lib/auth-access") return { checkAppUserAccess: async () => ({ ok: true, profile: { email: "user@example.com" } }) };
      if (id === "@/lib/supabase/server") return { createClient: async () => client(true) };
      if (id === "@/lib/supabase/admin") return { createAdminClient: () => client(false) };
      if (id.startsWith("@/")) return load(path.join(process.cwd(), id.slice(2) + ".ts"));
      return nativeRequire(id);
    };
    vm.runInThisContext(`(function(require,module,exports){${compiled}\n})`, { filename })(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }

  return { load };
}

async function dashboard(options) {
  assert.ok(fs.existsSync(routePath), "Dashboard route is not implemented yet.");
  const response = await setup(options).load(routePath).GET(new Request("http://localhost/api/dashboard"));
  assert.equal(response.status, 200);
  return response.json();
}

test("Superadmin retains all active modules but receives no Employee link without an Employee right", async () => {
  const data = await dashboard({ role: "superadmin" });
  const hr = data.modules.find((module) => module.code === "human_resources");
  assert.ok(hr);
  assert.deepEqual(hr.routes, []);
  assert.deepEqual(data.modules.map((module) => module.code), ["customer", "human_resources", "sales"]);
});

test("Superadmin Employee link follows the same action-right set as the Employee API", async () => {
  const data = await dashboard({ role: "superadmin", roleRights: ["edit_employee"] });
  const hr = data.modules.find((module) => module.code === "human_resources");
  assert.deepEqual(hr.routes, [{ code: "employees", name: "Employees", href: "/employees" }]);
});

test("Superadmin Dashboard remains available when the Employee-right lookup fails closed", async () => {
  const originalError = console.error;
  console.error = () => {};
  let data;
  try {
    data = await dashboard({ role: "superadmin", employeeRightsError: true });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(data.modules.map((module) => module.code), ["customer", "human_resources", "sales"]);
  assert.deepEqual(data.modules.find((module) => module.code === "human_resources").routes, []);
});

test("non-Superadmin HR module remains visible while only Employee action rights create the route", async () => {
  const withEmployeeRight = await dashboard({ roleRights: ["add_employee"] });
  assert.deepEqual(withEmployeeRight.modules.find((module) => module.code === "human_resources").routes, [
    { code: "employees", name: "Employees", href: "/employees" },
  ]);

  const otherHRRight = await dashboard({ roleRights: ["view_job_history"] });
  const hr = otherHRRight.modules.find((module) => module.code === "human_resources");
  assert.ok(hr);
  assert.deepEqual(hr.routes, []);
});

test("both manager roles have one Sales link even when the catalogue row is missing or inactive", async () => {
  for (const role of ["admin", "superadmin"]) {
    for (const salesModuleActive of [undefined, false, true]) {
      const data = await dashboard({ role, salesModuleActive });
      const sales = data.modules.filter((module) => module.code === "sales");
      assert.equal(sales.length, 1);
      assert.equal(sales[0].name, "Sales");
      assert.equal(sales[0].id, salesModuleActive ? 4 : "sales");
    }
  }
});

test("regular users without a Sales grant do not get the Sales link", async () => {
  for (const salesModuleActive of [undefined, false, true]) {
    const data = await dashboard({ salesModuleActive });
    assert.equal(data.modules.some((module) => module.code === "sales"), false);
  }
});
