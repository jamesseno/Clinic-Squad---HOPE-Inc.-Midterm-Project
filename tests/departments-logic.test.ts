import assert from "node:assert/strict";
import test from "node:test";
import {
  createDepartment,
  listDepartments,
  setDepartmentDeleted,
  updateDepartment,
  validateDepartmentCreate,
  validateDepartmentUpdate,
  type DepartmentRight,
} from "../app/api/departments/logic";

type Department = {
  deptcode: string;
  deptname: string;
  is_deleted: boolean;
  stamp: string;
};

type Store = {
  list(status: "active" | "inactive" | "all"): Promise<{ data: Department[]; error: null }>;
  insert(input: { deptcode: string; deptname: string }): Promise<DbResult<Department>>;
  find(deptcode: string): Promise<DbResult<Department>>;
  updateName(deptcode: string, deptname: string): Promise<DbResult<Department>>;
  setDeleted(deptcode: string, isDeleted: boolean): Promise<DbResult<Department>>;
};

type DbResult<T> = { data: T | null; error: { code?: string } | null };

function createStore(): Store {
  const rows = new Map<string, Department>();
  let stampNumber = 0;
  const save = (department: Department): Department => {
    stampNumber += 1;
    department.stamp = `EDIT test ${stampNumber}`;
    rows.set(department.deptcode, department);
    return { ...department };
  };

  return {
    async list(status) {
      return {
        data: [...rows.values()].filter((department) =>
          status === "all" || department.is_deleted === (status === "inactive"),
        ),
        error: null,
      };
    },
    async insert(input) {
      if (rows.has(input.deptcode)) return { data: null, error: { code: "23505" } };
      return {
        data: save({ ...input, is_deleted: false, stamp: "ADD test" }),
        error: null,
      };
    },
    async find(deptcode) {
      return { data: rows.get(deptcode) ? { ...rows.get(deptcode)! } : null, error: null };
    },
    async updateName(deptcode, deptname) {
      const current = rows.get(deptcode);
      if (!current || current.is_deleted) return { data: null, error: null };
      return { data: save({ ...current, deptname }), error: null };
    },
    async setDeleted(deptcode, isDeleted) {
      const current = rows.get(deptcode);
      if (!current || current.is_deleted === isDeleted) return { data: null, error: null };
      return { data: save({ ...current, is_deleted: isDeleted }), error: null };
    },
  };
}

test("allows any Department right to read active rows and requires delete access for admin filters", async () => {
  const store = createStore();
  const noRights = new Set<DepartmentRight>();
  const viewOnly = new Set<DepartmentRight>(["view_department"]);
  const addOnly = new Set<DepartmentRight>(["add_department"]);
  assert.deepEqual(validateDepartmentCreate({ deptcode: "FIN", deptname: "Finance" }), {
    ok: true,
    value: { deptcode: "FIN", deptname: "Finance" },
  });
  assert.equal((await createDepartment(noRights, store, { deptcode: "FIN", deptname: "Finance" })).status, 403);
  assert.equal((await listDepartments(noRights, "active", "", store)).status, 403);
  assert.equal((await listDepartments(noRights, "inactive", "", store)).status, 403);
  const active = await listDepartments(viewOnly, "active", "", store);
  assert.equal(active.status, 200);
  assert.equal((active.body.permissions as Record<string, unknown>).add, false);
  assert.equal((await listDepartments(addOnly, "active", "", store)).status, 200);
});

test("validates three-character codes, required names, and immutable edit codes", () => {
  assert.equal(validateDepartmentCreate({ deptcode: "FIN4", deptname: "Finance" }).ok, false);
  assert.equal(validateDepartmentCreate({ deptcode: "FIN", deptname: " " }).ok, false);
  assert.equal(validateDepartmentCreate({ deptcode: "FIN", deptname: "Department Name Too Long" }).ok, false);
  assert.equal(validateDepartmentUpdate({ deptcode: "OPS", deptname: "Operations" }).ok, false);
});

test("creates, rejects duplicates, edits, archives, hides, and restores a department", async () => {
  const store = createStore();
  const noRights = new Set<DepartmentRight>();
  const viewOnly = new Set<DepartmentRight>(["view_department"]);
  const add = new Set<DepartmentRight>(["add_department"]);
  const edit = new Set<DepartmentRight>(["edit_department"]);
  const remove = new Set<DepartmentRight>(["delete_department"]);

  const created = await createDepartment(add, store, { deptcode: "fin", deptname: " Finance " });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.department, { deptcode: "FIN", deptname: "Finance" });
  assert.equal((await createDepartment(add, store, { deptcode: "FIN", deptname: "Another Name" })).status, 409);
  const userView = await listDepartments(viewOnly, "active", "", store);
  const userRows = userView.body.departments as Array<Record<string, unknown>>;
  assert.equal(userRows.length, 1);
  assert.equal("status" in userRows[0], false);
  assert.equal("stamp" in userRows[0], false);
  assert.equal((await updateDepartment(noRights, store, "FIN", { deptname: "Unauthorized" })).status, 403);
  assert.equal((await setDepartmentDeleted(noRights, store, "FIN", false)).status, 403);

  const updated = await updateDepartment(edit, store, "FIN", { deptname: "Accounting" });
  assert.equal(updated.status, 200);
  assert.deepEqual(updated.body.department, { deptcode: "FIN", deptname: "Accounting" });

  assert.equal((await setDepartmentDeleted(noRights, store, "FIN", true)).status, 403);
  assert.equal((await setDepartmentDeleted(remove, store, "FIN", true)).status, 200);
  const hidden = await listDepartments(viewOnly, "active", "", store);
  assert.deepEqual(hidden.body.departments, []);

  const inactive = await listDepartments(remove, "inactive", "account", store);
  const departments = inactive.body.departments as Array<Record<string, unknown>>;
  assert.equal(departments[0].status, "Inactive");
  assert.equal(typeof departments[0].stamp, "string");

  assert.equal((await setDepartmentDeleted(remove, store, "FIN", false)).status, 200);
  const restored = await listDepartments(viewOnly, "active", "account", store);
  assert.equal((restored.body.departments as unknown[]).length, 1);
  assert.equal((await setDepartmentDeleted(remove, store, "FIN", false)).status, 409);
});

test("reports the database guard when active Job History references a department", async () => {
  const store = createStore();
  const add = new Set<DepartmentRight>(["add_department"]);
  const remove = new Set<DepartmentRight>(["delete_department"]);
  await createDepartment(add, store, { deptcode: "HR", deptname: "People" });

  const blockedStore: Store = {
    ...store,
    async setDeleted() {
      return { data: null, error: { code: "P0001" } };
    },
  };
  const result = await setDepartmentDeleted(remove, blockedStore, "HR", true);
  assert.equal(result.status, 409);
  assert.match(String(result.body.error), /Job History/i);
});
