import type { ValidationResult } from "@/lib/sprint2-validation";

export interface EmployeeFields {
  firstname: string;
  lastname: string;
  gender: "F" | "M" | null;
  birthdate: string | null;
  hiredate: string | null;
  sepdate: string | null;
}

export interface EmployeeCreateInput extends EmployeeFields {
  empno: string;
}

export type EmployeeEditInput = EmployeeFields;

function getRecord(payload: unknown): Record<string, unknown> | null {
  return typeof payload === "object" && payload !== null && !Array.isArray(payload)
    ? payload as Record<string, unknown>
    : null;
}

function textValue(record: Record<string, unknown>, key: string, maxLength: number, errors: Record<string, string>) {
  const value = typeof record[key] === "string" ? record[key].trim() : "";
  if (!value) errors[key] = "This field is required.";
  else if ([...value].length > maxLength) errors[key] = `Must be ${maxLength} characters or fewer.`;
  else if (value.includes("\0")) errors[key] = "Remove invalid characters.";
  return value;
}

function dateValue(record: Record<string, unknown>, key: string, errors: Record<string, string>) {
  const value = record[key];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    errors[key] = "Enter a valid date.";
    return null;
  }
  const year = Number(value.slice(0, 4));
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (year < 1 || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    errors[key] = "Enter a valid date.";
    return null;
  }
  return value;
}

export function validateEmployeeInput(payload: unknown): ValidationResult<EmployeeCreateInput>;
export function validateEmployeeInput(payload: unknown, editing: true): ValidationResult<EmployeeEditInput>;
export function validateEmployeeInput(payload: unknown, editing = false): ValidationResult<EmployeeCreateInput | EmployeeEditInput> {
  const keys = editing
    ? ["firstname", "lastname", "gender", "birthdate", "hiredate", "sepdate"]
    : ["empno", "firstname", "lastname", "gender", "birthdate", "hiredate", "sepdate"];
  const record = getRecord(payload);
  if (!record || Object.keys(record).some((key) => !keys.includes(key))) {
    return { ok: false, error: "Invalid Employee data.", fieldErrors: { form: "Submit only the Employee fields." } };
  }

  const fieldErrors: Record<string, string> = {};
  const empno = editing ? undefined : textValue(record, "empno", 5, fieldErrors);
  const firstname = textValue(record, "firstname", 15, fieldErrors);
  const lastname = textValue(record, "lastname", 15, fieldErrors);
  let gender: EmployeeFields["gender"] = null;
  const genderValue = record.gender;
  if (genderValue !== undefined && genderValue !== null && genderValue !== "") {
    if (genderValue === "F" || genderValue === "M") gender = genderValue;
    else fieldErrors.gender = "Choose F or M.";
  }
  const birthdate = dateValue(record, "birthdate", fieldErrors);
  const hiredate = dateValue(record, "hiredate", fieldErrors);
  const sepdate = dateValue(record, "sepdate", fieldErrors);

  if (sepdate && !hiredate) fieldErrors.hiredate = "Enter a hire date when a separation date is set.";
  else if (sepdate && hiredate && sepdate < hiredate) fieldErrors.sepdate = "Separation date cannot precede hire date.";

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, error: "Please correct the highlighted fields.", fieldErrors };
  }

  const value: EmployeeFields = { firstname, lastname, gender, birthdate, hiredate, sepdate };
  if (editing) return { ok: true, value };
  return { ok: true, value: { empno: empno ?? "", ...value } };
}

export function isEmployeeNo(value: string) {
  return value.length > 0 && value === value.trim() && [...value].length <= 5 && !value.includes("\0");
}
