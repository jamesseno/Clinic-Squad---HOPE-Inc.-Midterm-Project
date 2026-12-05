import type { ReactNode } from "react";
import Link from "next/link";
import { getSprint2ApiContext } from "@/lib/sprint2-api";
import { canReadAuditLog } from "@/lib/audit-access";
import workspaceStyles from "@/components/ModuleWorkspace.module.css";
import styles from "./Audit.module.css";

export const dynamic = "force-dynamic";

export default async function AuditLayout({ children }: { children: ReactNode }) {
  const context = await getSprint2ApiContext();
  if (context.ok && canReadAuditLog(context.access.roleCode)) return children;

  const returnHref = context.ok ? "/dashboard" : context.status === 401 ? "/" : null;
  return (
    <main className={`${workspaceStyles.state} ${styles.accessGate}`} role="alert">
      <div>
        <h1>{context.ok ? "Access denied" : "Audit history unavailable"}</h1>
        <p>
          {context.ok
            ? "Only active Superadmins can open audit history."
            : context.error}
        </p>
        {returnHref && <Link href={returnHref}>{context.ok ? "Back to workspace" : "Sign in"}</Link>}
      </div>
    </main>
  );
}
