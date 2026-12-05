export interface JobHistoryDraft {
  jobcode: string;
  effdate: string;
  salary: number;
  deptcode: string | null;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function normalizeEmployeeCode(value: string) {
  const code = value.trim().toUpperCase();
  return code.length > 0 && code.length <= 5 ? code : null;
}

export function normalizeJobCode(value: unknown) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return code.length > 0 && code.length <= 4 ? code : null;
}

export function normalizeDepartmentCode(value: unknown) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const code = value.trim().toUpperCase();
  if (!code) return null;
  return code.length <= 3 ? code : undefined;
}

export function isValidEffectiveDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function parseSalary(value: unknown) {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value.trim() : "";
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) return null;
  const salary = Number(text);
  return Number.isFinite(salary) && salary <= 99_999_999.99 ? salary : null;
}

export function parseJobHistoryDraft(value: unknown): JobHistoryDraft | null {
  if (!isObject(value) || Object.keys(value).some((key) => !["jobcode", "effdate", "salary", "deptcode"].includes(key))) return null;
  const jobcode = normalizeJobCode(value.jobcode);
  const deptcode = normalizeDepartmentCode(value.deptcode);
  const salary = parseSalary(value.salary);
  if (!jobcode || !isValidEffectiveDate(value.effdate) || salary === null || deptcode === undefined) return null;
  return { jobcode, effdate: value.effdate, salary, deptcode };
}

export function isSalaryOnlyPayload(value: unknown): value is { salary: number | string } {
  return isObject(value) && Object.keys(value).length === 1 && Object.hasOwn(value, "salary");
}
