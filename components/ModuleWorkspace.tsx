"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import styles from "./ModuleWorkspace.module.css";
import LoadingIndicator from "./LoadingIndicator";
import ThemeSwitch from "./ThemeSwitch";
import WorkspaceNavIcon from "./WorkspaceNavIcon";
import WorkspaceBrand from "@/components/WorkspaceBrand";
import type { WorkspaceBranding } from "@/lib/workspace-branding";
import { getWorkspaceModuleHref, type WorkspaceModule } from "@/lib/workspace-navigation";

interface WorkspaceData {
  user: { firstName: string; lastName: string; email: string };
  role: "superadmin" | "admin" | "user";
  modules: WorkspaceModule[];
  branding?: WorkspaceBranding;
}

interface ModuleWorkspaceProps {
  section: string;
  children: ReactNode;
  branding?: WorkspaceBranding;
  superadminOnly?: boolean;
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export default function ModuleWorkspace({ section, children, branding, superadminOnly }: ModuleWorkspaceProps) {
  const router = useRouter();
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspace = useCallback(async () => {
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store" });
      const body = (await response.json()) as WorkspaceData & { error?: string };
      if (!response.ok) {
        if (response.status === 401) {
          router.replace("/");
          return;
        }
        setError(body.error ?? "Could not load the workspace.");
        return;
      }
      setData(body);
    } catch {
      setError("Could not reach the workspace service.");
    }
  }, [router]);

  useEffect(() => {
    // Load the authenticated workspace after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkspace();
  }, [loadWorkspace]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/");
  }

  if (error) return <main className={styles.state} role="alert">{error}</main>;
  if (!data) return <main className={styles.state}><LoadingIndicator>Loading workspace…</LoadingIndicator></main>;

  const name = `${data.user.firstName} ${data.user.lastName}`.trim();
  const isManager = data.role === "admin" || data.role === "superadmin";
  const hrRoutes = data.modules.find((module) => module.code === "human_resources")?.routes ?? [];

  return (
      <div className={styles.page} data-workspace-shell>
        <aside className={styles.sidebar} aria-label="Workspace sidebar" data-workspace-sidebar>
        <WorkspaceBrand className={styles.brand} markClassName={styles.brandMark} branding={branding ?? data.branding} />
        <nav className={styles.nav} aria-label="Workspace navigation">
          <p className={styles.navLabel}>WORKSPACE</p>
          <Link className={styles.navLink} href="/dashboard">
            <WorkspaceNavIcon className={styles.navIcon} code="overview" />
            Overview
          </Link>
          <Link className={`${styles.navLink} ${section === "Operations" ? styles.navLinkActive : ""}`} aria-current={section === "Operations" ? "page" : undefined} href="/operations">
            <WorkspaceNavIcon className={styles.navIcon} code="operations" />
            Operations
          </Link>
          <Link className={styles.navLink} href="/management">
            <WorkspaceNavIcon className={styles.navIcon} code="settings" />
            Workspace management
          </Link>
          {data.modules.map((module) => {
            const href = module.code === "human_resources" ? null : getWorkspaceModuleHref(module);
            return href ? (
              <Link
                className={`${styles.navLink} ${section === module.name ? styles.navLinkActive : ""}`}
                href={href}
                key={module.id}
                aria-current={section === module.name ? "page" : undefined}
              >
                <WorkspaceNavIcon className={styles.navIcon} code={module.code} />
                {module.name}
              </Link>
            ) : null;
          })}
          {data.role === "superadmin" && (
            <>
              <p className={styles.navLabel}>SECURITY</p>
              <Link
                className={`${styles.navLink} ${section === "Audit" ? styles.navLinkActive : ""}`}
                href="/audit"
                aria-current={section === "Audit" ? "page" : undefined}
              >
                <WorkspaceNavIcon className={styles.navIcon} code="audit" />
                Audit history
              </Link>
            </>
          )}
          {hrRoutes.length > 0 && <>
            <p className={styles.navLabel}>HUMAN RESOURCES</p>
            {hrRoutes.map((route) => (
              <Link
                className={`${styles.navLink} ${section === route.name ? styles.navLinkActive : ""}`}
                href={route.href}
                key={route.code}
                aria-current={section === route.name ? "page" : undefined}
              >
                <WorkspaceNavIcon className={styles.navIcon} code={route.code} />
                {route.name}
              </Link>
            ))}
          </>}
          {isManager && (
            <>
              <p className={styles.navLabel}>ADMINISTRATION</p>
              <Link
                className={`${styles.navLink} ${section === "User management" ? styles.navLinkActive : ""}`}
                href="/users"
                aria-current={section === "User management" ? "page" : undefined}
              >
                <WorkspaceNavIcon className={styles.navIcon} code="users" />
                User management
              </Link>
              {data.role === "superadmin" && (
                <Link
                    className={`${styles.navLink} ${section === "System Settings" ? styles.navLinkActive : ""}`}
                    href="/settings"
                    aria-current={section === "System Settings" ? "page" : undefined}
                  >
                  <WorkspaceNavIcon className={styles.navIcon} code="settings" />
                  System Settings
                </Link>
              )}
            </>
          )}
        </nav>
        <div className={styles.footer}>
          <div className={styles.account}>
            <span className={styles.avatar} aria-hidden="true">{initials(name)}</span>
            <span><strong>{name}</strong><small>{data.role}</small></span>
          </div>
          <button className={styles.logout} type="button" onClick={logout}>Log out</button>
        </div>
      </aside>
      <div className={styles.body}>
        <header className={styles.topbar} data-workspace-topbar>
          <p className={styles.breadcrumb}>Workspace <span aria-hidden="true">/</span> <strong>{section}</strong></p>
          <div className={styles.topbarActions}>
            <ThemeSwitch />
            <span>{name}</span>
          </div>
        </header>
        <main className={styles.content}>
          {hrRoutes.some((route) => route.name === section) && (
            <nav className={styles.hrTabs} aria-label="Human Resources pages">
              {hrRoutes.map((route) => (
                <Link
                  key={route.code}
                  className={`${styles.navLink} ${route.name === section ? styles.navLinkActive : ""}`}
                  href={route.href}
                  aria-current={route.name === section ? "page" : undefined}
                >
                  {route.name}
                </Link>
              ))}
            </nav>
          )}
          {superadminOnly && data.role !== "superadmin"
            ? <p className={styles.error} role="alert">System Settings requires a Superadmin account.</p>
            : children}
        </main>
      </div>
    </div>
  );
}
