"use client";

import Link from "next/link";
import { useState } from "react";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import WorkspaceNavIcon from "@/components/WorkspaceNavIcon";
import { roleNames } from "@/lib/management";
import { getWorkspaceDisplayModules, getWorkspaceModuleHref } from "@/lib/workspace-navigation";
import DashboardSummary from "./DashboardSummary";
import styles from "./Dashboard.module.css";

export default function DashboardPage() {
  const [moduleNotice, setModuleNotice] = useState<string | null>(null);
    const [greeting] = useState(() => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return "Good morning";
    if (hour >= 12 && hour < 18) return "Good afternoon";
    return "Good evening";
  });

  return <ModuleWorkspace section="Overview">{data => {
    const isManager = data.role !== "user";
    const modules = getWorkspaceDisplayModules(data.modules).map(module => ({ ...module, href: getWorkspaceModuleHref(module) }));
    const availableModules = modules.filter(module => module.href).length;

    return <div className={styles.overview}>
      <section className={styles.welcome} aria-labelledby="welcome-title">
        <div className={styles.welcomeContent}>
                   <h1 id="welcome-title">{data.user.firstName ? `${greeting}, ${data.user.firstName}` : greeting}</h1>
          <p>See how the workspace is doing and get straight to your tools.</p>
          <div className={styles.welcomeActions}>
            {isManager && <Link className={styles.welcomePrimary} href="/management">Open dashboards <span aria-hidden="true">→</span></Link>}
            <a className={isManager ? styles.welcomeSecondary : styles.welcomePrimary} href="#workspace-modules">
              Browse modules <span aria-hidden="true">↓</span>
            </a>
          </div>
        </div>
        <dl className={styles.workspaceDetails}>
          <div><dt>Account role</dt><dd>{roleNames[data.role]}</dd></div>
          <div><dt>Available modules</dt><dd>{availableModules}</dd></div>
          {isManager && data.pendingApprovals !== null && <div>
            <dt>Pending approvals</dt>
            <dd><Link href="/users" aria-label={`${data.pendingApprovals} pending approvals. Open User management.`}>
              {data.pendingApprovals} <span aria-hidden="true">→</span>
            </Link></dd>
          </div>}
        </dl>
      </section>

      <DashboardSummary />

      {isManager && <section className={styles.shortcuts} aria-labelledby="operations-title">
        <div className={styles.sectionHeading}>
          <h2 id="operations-title">Quick actions</h2>
          <Link href="/operations">All operations <span aria-hidden="true">→</span></Link>
        </div>
        <div className={styles.shortcutGrid}>
          <Link className={styles.moduleTile} href="/operations#operations-purchase-orders">
            <WorkspaceNavIcon className={styles.moduleIcon} code="sales" />
            <span><strong>Purchase orders and deliveries</strong><small>Record orders and receive stock.</small></span>
            <span className={styles.arrow} aria-hidden="true">→</span>
          </Link>
          <Link className={styles.moduleTile} href="/operations#operations-inventory">
            <WorkspaceNavIcon className={styles.moduleIcon} code="product" />
            <span><strong>Inventory and low stock</strong><small>Check stock levels and find items to reorder.</small></span>
            <span className={styles.arrow} aria-hidden="true">→</span>
          </Link>
        </div>
      </section>}

      <section id="workspace-modules" className={styles.modules} aria-labelledby="modules-title">
        <div className={styles.sectionHeading}><h2 id="modules-title">Workspace modules</h2></div>
        {moduleNotice && <p className={styles.moduleNotice} role="status">{moduleNotice}</p>}
        {modules.length ? <div className={styles.moduleGrid}>
          {modules.map(module => {
            const content = <>
              <WorkspaceNavIcon className={styles.moduleIcon} code={module.code} />
              <span><strong>{module.name}</strong>{module.description && <small>{module.description}</small>}</span>
              <span className={styles.arrow} aria-hidden="true">→</span>
            </>;
            return module.href ? <Link className={styles.moduleTile} href={module.href} key={module.id}>{content}</Link>
              : <button type="button" className={styles.moduleTile} key={module.id} onClick={() => setModuleNotice(
                module.code === "human_resources" ? "Your account has no assigned Human Resources pages." : `${module.name} does not have an available page.`,
              )}>{content}</button>;
          })}
        </div> : <p className={styles.empty}>No modules assigned. Contact your administrator for access.</p>}
      </section>
    </div>;
  }}</ModuleWorkspace>;
}
