export interface WorkspaceBranding {
  companyName: string;
  logo: string | null;
}

export const defaultWorkspaceBranding: WorkspaceBranding = { companyName: "Hope, Inc.", logo: null };
export const maximumLogoBytes = 100 * 1024;
export const maximumCompanyNameLength = 80;
export const brandingColumns = "company_name, logo";

export function mapWorkspaceBranding(row: { company_name: string; logo: string | null }): WorkspaceBranding {
  return { companyName: row.company_name, logo: row.logo };
}
