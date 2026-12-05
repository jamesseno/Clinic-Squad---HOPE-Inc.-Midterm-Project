export type DepartmentRight = "view_department" | "add_department" | "edit_department" | "delete_department";
export type DepartmentRights = ReadonlySet<DepartmentRight>;
export type DepartmentStatus = "active" | "inactive" | "all";

export interface DepartmentRow {
  deptcode: string;
  deptname: string | null;
  is_deleted: boolean;
  stamp?: string | null;
}

export interface DepartmentInput {
  deptcode: string;
  deptname: string;
}

export interface DepartmentStore {
  list(status: DepartmentStatus, includeAdminMetadata: boolean): Promise<DatabaseResult<DepartmentRow[]>>;
  insert(input: DepartmentInput): Promise<DatabaseResult<DepartmentRow>>;
  find(deptcode: string): Promise<DatabaseResult<DepartmentRow>>;
  updateName(deptcode: string, deptname: string): Promise<DatabaseResult<DepartmentRow>>;
  setDeleted(deptcode: string, isDeleted: boolean): Promise<DatabaseResult<DepartmentRow>>;
}

interface DatabaseError {
  code?: string;
  message?: string;
}

interface DatabaseResult<T> {
  data: T | null;
  error: DatabaseError | null;
}

export interface DepartmentServiceResult {
  status: number;
  body: Record<string, unknown>;
}

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string; fieldErrors: Record<string, string> };

function recordOf(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function hasOnlyKeys(record: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(record).every((key) => keys.includes(key));
}

export function normalizeDepartmentCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const deptcode = value.trim().toUpperCase();
  return /^[A-Z0-9]{1,3}$/.test(deptcode) ? deptcode : null;
}

function readDepartmentName(value: unknown, fieldErrors: Record<string, string>) {
  if (typeof value !== "string" || value.trim().length === 0) {
    fieldErrors.deptname = "Enter a department name.";
    return "";
  }
  const deptname = value.trim();
  if ([...deptname].length > 20) fieldErrors.deptname = "Use 20 characters or fewer.";
  return deptname;
}

export function validateDepartmentCreate(payload: unknown): ValidationResult<DepartmentInput> {
  const record = recordOf(payload);
  if (!record || !hasOnlyKeys(record, ["deptcode", "deptname"])) {
    return { ok: false, error: "Invalid department data.", fieldErrors: { form: "Invalid department data." } };
  }

  const fieldErrors: Record<string, string> = {};
  const deptcode = normalizeDepartmentCode(record.deptcode);
  if (!deptcode) fieldErrors.deptcode = "Use 1 to 3 letters or numbers.";
  const deptname = readDepartmentName(record.deptname, fieldErrors);
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: "Check the department fields.", fieldErrors };
  }
  return { ok: true, value: { deptcode: deptcode!, deptname } };
}

export function validateDepartmentUpdate(payload: unknown): ValidationResult<{ deptname: string }> {
  const record = recordOf(payload);
  if (!record || !hasOnlyKeys(record, ["deptname"])) {
    return { ok: false, error: "Invalid department data.", fieldErrors: { form: "Department code cannot be changed." } };
  }

  const fieldErrors: Record<string, string> = {};
  const deptname = readDepartmentName(record.deptname, fieldErrors);
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: "Check the department fields.", fieldErrors };
  }
  return { ok: true, value: { deptname } };
}

function databaseFailure(error: DatabaseError): DepartmentServiceResult {
  if (error.code === "23505") {
    return { status: 409, body: { error: "A department with that code already exists." } };
  }
  if (error.code === "P0001") {
    return { status: 409, body: { error: "Active Job History records still reference this department." } };
  }
  if (error.code === "42501") {
    return { status: 403, body: { error: "You do not have permission to perform this action." } };
  }
  if (error.code === "PGRST204" || error.code === "PGRST205") {
    return { status: 503, body: { error: "The Department database schema is not ready." } };
  }
  return { status: 500, body: { error: "The department could not be saved." } };
}

function forbidden(message: string): DepartmentServiceResult {
  return { status: 403, body: { error: message } };
}

export async function listDepartments(
  rights: DepartmentRights,
  status: DepartmentStatus,
  search: string,
  store: DepartmentStore,
): Promise<DepartmentServiceResult> {
  const canDelete = rights.has("delete_department");
  const canAccess = rights.has("view_department")
    || rights.has("add_department")
    || rights.has("edit_department")
    || canDelete;
  if (!canAccess) return forbidden("You do not have Department access.");
  if (status !== "active" && !canDelete) {
    return forbidden("You need the delete-department right to view inactive departments.");
  }
  if (search.length > 100) return { status: 400, body: { error: "Search text is too long." } };

  const { data, error } = await store.list(status, canDelete);
  if (error) return databaseFailure(error);

  const query = search.trim().toLowerCase();
  const departments = (data ?? [])
    .filter((row) => status === "all" || row.is_deleted === (status === "inactive"))
    .filter((row) => !query || [row.deptcode, row.deptname]
      .some((value) => value?.toLowerCase().includes(query)))
    .map((row) => ({
      deptcode: row.deptcode,
      deptname: row.deptname,
      ...(canDelete ? { status: row.is_deleted ? "Inactive" : "Active", stamp: row.stamp } : {}),
    }));

  return {
    status: 200,
    body: {
      departments,
      permissions: {
        add: rights.has("add_department"),
        edit: rights.has("edit_department"),
        delete: canDelete,
        canViewDeleted: canDelete,
      },
    },
  };
}

export async function createDepartment(
  rights: DepartmentRights,
  store: DepartmentStore,
  payload: unknown,
): Promise<DepartmentServiceResult> {
  if (!rights.has("add_department")) return forbidden("You cannot add departments.");
  const validation = validateDepartmentCreate(payload);
  if (!validation.ok) {
    return { status: 400, body: { error: validation.error, fieldErrors: validation.fieldErrors } };
  }

  const { data, error } = await store.insert(validation.value);
  if (error) return databaseFailure(error);
  if (!data) return { status: 503, body: { error: "The database did not return the department." } };
  return {
    status: 201,
    body: { department: { deptcode: data.deptcode, deptname: data.deptname } },
  };
}

export async function updateDepartment(
  rights: DepartmentRights,
  store: DepartmentStore,
  pathCode: unknown,
  payload: unknown,
): Promise<DepartmentServiceResult> {
  if (!rights.has("edit_department")) return forbidden("You cannot edit departments.");
  const deptcode = normalizeDepartmentCode(pathCode);
  if (!deptcode) return { status: 400, body: { error: "Invalid department code." } };
  const validation = validateDepartmentUpdate(payload);
  if (!validation.ok) {
    return { status: 400, body: { error: validation.error, fieldErrors: validation.fieldErrors } };
  }

  const { data, error } = await store.updateName(deptcode, validation.value.deptname);
  if (error) return databaseFailure(error);
  if (!data) return { status: 404, body: { error: "Active department not found." } };
  return { status: 200, body: { department: { deptcode: data.deptcode, deptname: data.deptname } } };
}

export async function setDepartmentDeleted(
  rights: DepartmentRights,
  store: DepartmentStore,
  pathCode: unknown,
  isDeleted: boolean,
): Promise<DepartmentServiceResult> {
  if (!rights.has("delete_department")) {
    return forbidden(isDeleted ? "You cannot archive departments." : "You cannot restore departments.");
  }
  const deptcode = normalizeDepartmentCode(pathCode);
  if (!deptcode) return { status: 400, body: { error: "Invalid department code." } };

  const { data: current, error: findError } = await store.find(deptcode);
  if (findError) return databaseFailure(findError);
  if (!current) return { status: 404, body: { error: "Department not found." } };
  if (current.is_deleted === isDeleted) {
    return { status: 409, body: { error: isDeleted ? "Department is already inactive." : "Department is already active." } };
  }

  const { data, error } = await store.setDeleted(deptcode, isDeleted);
  if (error) return databaseFailure(error);
  if (!data) return { status: 409, body: { error: "Department status changed. Refresh the list and try again." } };
  return {
    status: 200,
    body: { department: { deptcode: data.deptcode, is_deleted: data.is_deleted } },
  };
}
