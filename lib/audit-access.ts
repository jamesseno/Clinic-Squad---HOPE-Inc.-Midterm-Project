export function canReadAuditLog(roleCode: string) {
  return roleCode === "superadmin";
}

export function mapAuditReadError(error: { code?: string }) {
  return error.code === "42501"
    ? {
        status: 503,
        error: "Audit history could not be loaded. Try again or contact an administrator.",
      }
    : null;
}
