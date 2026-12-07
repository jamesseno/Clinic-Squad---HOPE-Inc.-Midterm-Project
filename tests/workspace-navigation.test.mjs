import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const navigationPath = path.join(process.cwd(), "lib/workspace-navigation.ts");

function loadNavigation() {
  assert.ok(fs.existsSync(navigationPath), "Rights-aware workspace navigation is not implemented yet.");
  const source = ts.transpileModule(fs.readFileSync(navigationPath, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const loadedModule = { exports: {} };
  vm.runInThisContext(`(function(module,exports){${source}\n})`, { filename: navigationPath })(loadedModule, loadedModule.exports);
  return loadedModule.exports;
}

test("Human Resources tile opens Employees only for an Employee action right", () => {
  const { attachHRRoutes, getWorkspaceModuleHref } = loadNavigation();
  const modules = [
    { id: 1, code: "customer", name: "Customers", description: "Customer module" },
    { id: 2, code: "human_resources", name: "Human Resources", description: "HR module" },
  ];
  const [customer, hr] = attachHRRoutes(modules, ["add_employee"]);
  assert.equal(getWorkspaceModuleHref(customer), "/customers");
  assert.equal(getWorkspaceModuleHref(hr), "/employees");
  assert.deepEqual(hr.routes, [{ code: "employees", name: "Employees", href: "/employees" }]);
});

test("Human Resources module stays visible without links for unrelated or history-only rights", () => {
  const { attachHRRoutes, getWorkspaceModuleHref } = loadNavigation();
  const modules = [{ id: 2, code: "human_resources", name: "Human Resources", description: "HR module" }];
  for (const rights of [[], ["view_job_history"], ["top_sales"]]) {
    const attached = attachHRRoutes(modules, rights);
    assert.equal(attached.length, 1);
    const [hr] = attached;
    assert.deepEqual(hr.routes, []);
    assert.equal(getWorkspaceModuleHref(hr), null);
  }
});

test("each Employee action right enables the same single sidebar route", () => {
  const { attachHRRoutes } = loadNavigation();
  const hrModule = [{ id: 2, code: "human_resources", name: "Human Resources", description: "HR module" }];
  for (const right of ["add_employee", "edit_employee", "delete_employee"]) {
    assert.deepEqual(attachHRRoutes(hrModule, [right])[0].routes, [{ code: "employees", name: "Employees", href: "/employees" }]);
  }
});

test("HR entries and Reports open from the workspace", () => {
  const { attachHRRoutes, getWorkspaceModuleHref } = loadNavigation();
  const modules = [
    { id: 2, code: "human_resources", name: "Human Resources", description: null },
    { id: 3, code: "reports", name: "Reports", description: null },
  ];
  const [hr, reports] = attachHRRoutes(modules, ["add_job", "edit_department"]);
  assert.deepEqual(hr.routes.map(({ href }) => href), ["/jobs", "/departments"]);
  assert.equal(getWorkspaceModuleHref(hr), "/jobs");
  assert.equal(getWorkspaceModuleHref(reports), "/reports");
});
