const clinicSupabaseUrl = "https://jqiypzdrobhxppoawsxl.supabase.co";
const configured = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED;

export const googleAuthEnabled = configured
  ? configured === "true"
  : process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") === clinicSupabaseUrl;
