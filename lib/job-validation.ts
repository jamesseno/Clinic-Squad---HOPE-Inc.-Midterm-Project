import type { ValidationResult } from "@/lib/sprint2-validation";

export interface JobInput { jobcode: string; jobdesc: string }

export function validateJobInput(payload: unknown, editing = false): ValidationResult<JobInput | Pick<JobInput, "jobdesc">> {
  const allowed = editing ? ["jobdesc"] : ["jobcode", "jobdesc"];
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)
    || Object.keys(payload).some((key) => !allowed.includes(key))) {
    return { ok: false, error: "Invalid job data.", fieldErrors: { form: "Submit only the job fields." } };
  }
  const record = payload as Record<string, unknown>;
  const fieldErrors: Record<string, string> = {};
  const values: Record<string, string> = {};
  for (const key of allowed) {
    const value = typeof record[key] === "string" ? record[key].trim() : "";
    const max = key === "jobcode" ? 4 : 20;
    if (!value) fieldErrors[key] = "This field is required.";
    else if ([...value].length > max) fieldErrors[key] = `Must be ${max} characters or fewer.`;
    else if (value.includes("\0")) fieldErrors[key] = "Remove invalid characters.";
    values[key] = value;
  }
  if (Object.keys(fieldErrors).length) return { ok: false, error: "Please correct the highlighted fields.", fieldErrors };
  return { ok: true, value: editing ? { jobdesc: values.jobdesc } : { jobcode: values.jobcode, jobdesc: values.jobdesc } };
}

export function isJobCode(value: string) {
  return value.length > 0 && value === value.trim() && [...value].length <= 4 && !value.includes("\0");
}
