"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import styles from "./ModuleWorkspace.module.css";
import LoadingIndicator from "./LoadingIndicator";
import ThemeSwitch from "./ThemeSwitch";
import WorkspaceNavIcon from "./WorkspaceNavIcon";
import WorkspaceBrand from "./WorkspaceBrand";
import { roleNames } from "@/lib/management";
import type { WorkspaceBranding } from "@/lib/workspace-branding";
import { getWorkspaceDisplayModules, getWorkspaceModuleHref, type WorkspaceModule } from "@/lib/workspace-navigation";

interface WorkspaceData {
  user: { firstName: string; lastName: string; email: string };
  role: "superadmin" | "admin" | "user";
  modules: WorkspaceModule[];
  pendingApprovals: number | null;
  branding?: WorkspaceBranding;
}

interface ModuleWorkspaceProps {
  section: string;
  children: ReactNode | ((data: WorkspaceData) => ReactNode);
  branding?: WorkspaceBranding;
  superadminOnly?: boolean;
}

type Destination = { href: string; name: string; code: string; alternates?: string[] };

function workspaceGroups(data: WorkspaceData) {
  const modules = getWorkspaceDisplayModules(data.modules).flatMap(module => {
    const href = module.code === "human_resources" ? null : getWorkspaceModuleHref(module);
    if (!href) return [];
    const alternates = module.code === "product" ? ["/products"] : module.code === "sales" ? ["/sales"] : [];
    return [{ href, name: module.name, code: module.code, alternates }];
  });
  const people = data.modules.find(module => module.code === "human_resources")?.routes ?? [];
  const administration: Destination[] = [];
  if (data.role !== "user") administration.push({ href: "/users", name: "User management", code: "users" });
  if (data.role === "superadmin") {
    administration.push({ href: "/audit", name: "Audit history", code: "audit" });
    administration.push({ href: "/settings", name: "System Settings", code: "settings" });
  }
  return [
    { title: "Workspace", links: [
      { href: "/dashboard", name: "Overview", code: "overview" },
      { href: "/operations", name: "Operations", code: "operations" },
      { href: "/management", name: "Workspace management", code: "settings", alternates: ["/management/dashboards", "/management/settings", "/management/audit", "/management/users"] },
    ] as Destination[] },
    { title: "Business", links: modules },
    { title: "Human Resources", links: people },
    { title: "Administration", links: administration },
  ].filter(group => group.links.length > 0);
}

export default function ModuleWorkspace({ section, children, branding, superadminOnly }: ModuleWorkspaceProps) {
  const router = useRouter();
  const pathname = usePathname();
  const mobileMenu = useRef<HTMLDialogElement>(null);
  const pageFinder = useRef<HTMLDialogElement>(null);
  const profileDialog = useRef<HTMLDialogElement>(null);
  const finderInput = useRef<HTMLInputElement>(null);
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  const loadWorkspace = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/dashboard", { cache: "no-store", signal });
      const body = await response.json() as WorkspaceData & { error?: string };
      if (signal?.aborted) return;
      if (response.status === 401) {
        router.replace("/");
      } else if (response.ok) {
        setData(body);
      } else {
        setError(body.error ?? "Could not load the workspace.");
      }
    } catch {
      if (!signal?.aborted) setError("Could not reach the workspace service.");
    }
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    // The loader updates state after the network request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkspace(controller.signal);
    return () => controller.abort();
  }, [loadWorkspace]);

  function openFinder() {
    if (!pageFinder.current || mobileMenu.current?.open) return;
    pageFinder.current.showModal();
    finderInput.current?.focus();
  }

  useEffect(() => {
    function keyboardShortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || document.querySelector("dialog[open]")) return;
      if (!pageFinder.current) return;
      event.preventDefault();
      openFinder();
    }
    window.addEventListener("keydown", keyboardShortcut);
    return () => window.removeEventListener("keydown", keyboardShortcut);
  }, []);

  async function logout() {
    setLogoutError(null);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("Sign out failed");
      router.replace("/");
    } catch {
      setLogoutError("Could not log out. Try again.");
    }
  }

  if (error) return <main className={styles.state}><div className={styles.retryPanel}>
    <p role="alert">{error}</p>
    <button className={styles.primary} type="button" onClick={() => {setError(null);void loadWorkspace();}}>Try again</button>
  </div></main>;
  if (!data) return <main className={styles.state}><LoadingIndicator>Loading workspace…</LoadingIndicator></main>;

  const name = [data.user.firstName, data.user.lastName].filter(Boolean).join(" ").trim() || data.user.email;
  const workspaceBranding = branding ?? data.branding;
  const roleName = roleNames[data.role];
  const initials = name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join("");
  const hrRoutes = data.modules.find(module => module.code === "human_resources")?.routes ?? [];
  const groups = workspaceGroups(data);
  const searchTerms = search.trim().toLowerCase().split(/\s+/);
  const matchingPages = groups.flatMap(group => group.links.filter(link => {
    const searchableText = `${link.name} ${group.title} ${link.href}`.toLowerCase();
    return searchTerms.every(term => searchableText.includes(term));
  }));

  function isCurrent(link: Destination) {
    return pathname === link.href.split("?")[0] || link.alternates?.some(path => pathname === path || pathname.startsWith(path + "/"));
  }

  function navigationLink(link: Destination, source?: "menu" | "finder") {
    const current = isCurrent(link);
    return <Link key={link.href} href={link.href} aria-current={current ? "page" : undefined}
      onNavigate={source ? () => (source === "menu" ? mobileMenu : pageFinder).current?.close() : undefined}
      className={`${styles.navLink} ${current ? styles.navLinkActive : ""}`}>
      <WorkspaceNavIcon className={styles.navIcon} code={link.code} />
      {link.name}
    </Link>;
  }

  function sidebarContent(isMobile = false) {
    return <>
      <div className={styles.sidebarHead}>
        <WorkspaceBrand className={styles.brand} markClassName={styles.brandMark} branding={workspaceBranding} />
        {isMobile && <button type="button" className={styles.iconButton} aria-label="Close menu" onClick={() => mobileMenu.current?.close()}>
          <WorkspaceNavIcon code="close" className={styles.toolIcon} />
        </button>}
      </div>
      <nav className={styles.nav} aria-label="Workspace navigation">
        {groups.map(group => <div className={styles.navGroup} key={group.title}>
          <p className={styles.navLabel}>{group.title}</p>
          {group.links.map(link => navigationLink(link, isMobile ? "menu" : undefined))}
        </div>)}
      </nav>
      <div className={styles.footer}>
        <div className={styles.account}>
          <span className={styles.avatar} aria-hidden="true">{initials}</span>
          <span><strong>{name}</strong><small>{roleName}</small></span>
        </div>
        <button className={styles.logout} type="button" onClick={logout}>Log out</button>
        {logoutError && <p className={styles.error} role="alert">{logoutError}</p>}
      </div>
    </>;
  }

  return <div className={styles.page} data-workspace-shell>
    <a className={styles.skip} href="#workspace-content">Skip to content</a>
    <aside className={styles.sidebar} aria-label="Workspace sidebar" data-workspace-sidebar>
      {sidebarContent()}
    </aside>
    <dialog className={styles.mobileMenu} ref={mobileMenu} aria-label="Workspace menu">
      {sidebarContent(true)}
    </dialog>
    <div className={styles.body}>
      <header className={styles.topbar} data-workspace-topbar>
        <div className={styles.topbarLeading}>
          <button className={`${styles.iconButton} ${styles.menuButton}`} type="button" aria-label="Open menu"
            aria-haspopup="dialog" onClick={() => mobileMenu.current?.showModal()}>
            <WorkspaceNavIcon code="menu" className={styles.toolIcon} />
          </button>
          <p className={styles.breadcrumb}><Link href="/dashboard">Workspace</Link><span aria-hidden="true">/</span><strong>{section}</strong></p>
        </div>
        <div className={styles.topbarActions}>
          <button className={styles.findButton} type="button" aria-label="Find a page" aria-haspopup="dialog"
            aria-keyshortcuts="Control+K Meta+K" onClick={openFinder}>
            <WorkspaceNavIcon code="search" className={styles.toolIcon} />
            <span>Find a page</span>
            <kbd>Ctrl K</kbd>
          </button>
          <ThemeSwitch />
          <button className={`${styles.iconButton} ${styles.profileButton}`} type="button" aria-label="My profile"
            aria-haspopup="dialog" onClick={() => profileDialog.current?.showModal()}>
            <span className={styles.avatar} aria-hidden="true">{initials}</span>
            <span className={styles.profileButtonLabel}>Profile</span>
          </button>
        </div>
      </header>
      <main className={styles.content} id="workspace-content" tabIndex={-1}>
        {hrRoutes.some(route => route.name === section) && <nav className={styles.hrTabs} aria-label="Human Resources pages">
          {hrRoutes.map(route => navigationLink(route))}
        </nav>}
        {superadminOnly && data.role !== "superadmin"
          ? <p className={styles.error} role="alert">System Settings requires a Superadmin account.</p>
          : typeof children === "function" ? children(data) : children}
      </main>
    </div>
    <dialog className={styles.profileDialog} ref={profileDialog} aria-labelledby="workspace-profile-title">
      <div className={styles.dialogHeader}>
        <h2 id="workspace-profile-title">My profile</h2>
        <form method="dialog">
          <button type="submit" className={styles.iconButton} aria-label="Close profile">
            <WorkspaceNavIcon code="close" className={styles.toolIcon} />
          </button>
        </form>
      </div>
      <dl className={styles.profileDetails}>
        <div><dt>Name</dt><dd>{name}</dd></div>
        <div><dt>Email</dt><dd>{data.user.email}</dd></div>
        <div><dt>Role</dt><dd>{roleName}</dd></div>
      </dl>
    </dialog>
    <dialog className={styles.finder} ref={pageFinder} aria-labelledby="workspace-finder-title" onClose={() => setSearch("")}>
      <div className={styles.dialogHeader}>
        <h2 id="workspace-finder-title">Find a page</h2>
        <button type="button" className={styles.iconButton} aria-label="Close page finder" onClick={() => pageFinder.current?.close()}>
          <WorkspaceNavIcon code="close" className={styles.toolIcon} />
        </button>
      </div>
      <form onSubmit={event => {
        event.preventDefault();
        if (!matchingPages[0]) return;
        pageFinder.current?.close();
        router.push(matchingPages[0].href);
      }}>
        <input ref={finderInput} className={styles.search} type="search" aria-label="Search pages" placeholder="Search pages"
          value={search} onChange={event => setSearch(event.target.value)} onKeyDown={event => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            pageFinder.current?.close();
          }} />
      </form>
      <div className={styles.finderResults}>
        {matchingPages.length ? matchingPages.map(link => navigationLink(link, "finder"))
          : <p className={styles.empty} role="status">No matching pages.</p>}
      </div>
    </dialog>
  </div>;
}
