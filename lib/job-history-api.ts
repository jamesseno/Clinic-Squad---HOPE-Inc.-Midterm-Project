import { mapBusinessDatabaseError } from "@/lib/sprint2-api";

export function isAssignmentDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isAssignmentSalary(value: string) {
  return /^\d{1,8}(?:\.\d{1,2})?$/.test(value);
}

export function mapJobHistoryError(error: { code?: string; message?: string }, operation: string) {
  if (error.code === "23505") return { error: "An assignment already exists for this effective date.", status: 409 };
  if (error.code === "23503" || error.code === "23514") {
    return { error: "The employee, job, or department is missing or inactive. Refresh and try again.", status: 409 };
  }
  if (error.code === "22023" || error.code === "22008") {
    return { error: "The job history details are invalid.", status: 400 };
  }
  return mapBusinessDatabaseError(error, operation);
}
