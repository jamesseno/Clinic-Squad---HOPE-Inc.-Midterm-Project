"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import styles from "@/components/ModuleWorkspace.module.css";
import profileStyles from "./EmployeeProfile.module.css";
import JobHistoryManager from "./jobs/JobHistoryManager";

interface EmployeeProfileData {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  gender?: "F" | "M" | null;
  birthdate?: string | null;
  hiredate?: string | null;
  sepdate?: string | null;
  status?: "Active" | "Separated" | "Inactive";
}

interface HistoryPermissions {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  canViewDeleted: boolean;
  canRestore: boolean;
}

interface EmployeeProfileResponse {
  profile?: EmployeeProfileData;
  currentAssignment?: { jobcode: string | null; jobdesc: string | null; effdate: string | null; deptcode: string | null; deptname: string | null } | null;
  permissions?: { history: HistoryPermissions };
  error?: string;
}

interface Props { empno: string }

function showDate(value: string | null | undefined) {
  return value || "Not recorded";
}

export default function EmployeeProfile({ empno }: Props) {
  const router = useRouter();
  const [profile, setProfile] = useState<EmployeeProfileData | null>(null);
  const [currentAssignment, setCurrentAssignment] = useState<EmployeeProfileResponse["currentAssignment"]>(null);
  const [assignmentError, setAssignmentError] = useState<string | null>(null);
  const [historyPermissions, setHistoryPermissions] = useState<HistoryPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfile = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(empno)}/profile`, { cache: "no-store", signal });
      const body = await response.json() as EmployeeProfileResponse;
      if (!response.ok || !body.profile || !body.permissions) {
        setProfile(null);
        setCurrentAssignment(null);
        setHistoryPermissions(null);
        if (response.status === 401) router.replace("/");
        setError(response.status === 404 ? "This Employee profile is unavailable." : body.error ?? "Could not load this Employee profile.");
        return;
      }
      setProfile(body.profile);
      setCurrentAssignment(body.currentAssignment ?? null);
      setAssignmentError(null);
      setHistoryPermissions(body.permissions.history);
    } catch {
      if (!signal?.aborted) {
        setProfile(null);
        setCurrentAssignment(null);
        setHistoryPermissions(null);
        setError("Could not reach the Employee service. Try again.");
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [empno, router]);

  const refreshCurrentAssignment = useCallback(async () => {
    setAssignmentError(null);
    try {
      const response = await fetch(`/api/employees/${encodeURIComponent(empno)}/profile`, { cache: "no-store" });
      const body = await response.json() as EmployeeProfileResponse;
      if (response.status === 401) {
        router.replace("/");
        return;
      }
      if (!response.ok || !body.profile) throw new Error("profile refresh failed");
      setCurrentAssignment(body.currentAssignment ?? null);
    } catch {
      setAssignmentError("Current assignment could not be refreshed. Reload the profile.");
    }
  }, [empno, router]);

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronize this profile with its Employee number
    void loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile]);

  const name = profile
    ? [profile.firstname, profile.lastname].filter(Boolean).join(" ") || `Employee ${profile.empno}`
    : `Employee ${empno}`;
  const canManageHistory = historyPermissions && [
    historyPermissions.view,
    historyPermissions.add,
    historyPermissions.edit,
    historyPermissions.delete,
  ].some(Boolean);

  return (
    <>
      <header className={styles.heading}>
        <div>
          <h1>{name}</h1>
          {profile && <p>Employee {profile.empno}{profile.status ? ` · ${profile.status}` : ""}</p>}
        </div>
        <Link className={styles.secondary} href="/employees">Back to employees</Link>
      </header>

      {loading ? (
        <p className={styles.empty} role="status">Loading Employee profile…</p>
      ) : error ? (
        <div className={profileStyles.errorState}>
          <p className={styles.error} role="alert">{error}</p>
          <button className={styles.secondary} type="button" onClick={() => void loadProfile()}>Retry</button>
        </div>
      ) : profile ? (
        <>
          <section className={profileStyles.profile} aria-labelledby="employment-heading">
            <h2 id="employment-heading">Employment</h2>
            <dl className={profileStyles.details}>
              <div><dt>Employee number</dt><dd>{profile.empno}</dd></div>
              {profile.hiredate !== undefined && <div><dt>Hire date</dt><dd>{showDate(profile.hiredate)}</dd></div>}
              {profile.status && <div><dt>Separation date</dt><dd>{showDate(profile.sepdate)}</dd></div>}
            </dl>
            <h2 className={profileStyles.personalHeading}>Current assignment</h2>
            {currentAssignment ? (
              <p className={profileStyles.assignment}>
                <strong>{currentAssignment.jobdesc ?? currentAssignment.jobcode ?? "Job not recorded"}</strong>
                <span>{currentAssignment.deptname ?? currentAssignment.deptcode ?? "Department not recorded"}</span>
                <time dateTime={currentAssignment.effdate ?? undefined}>Effective {showDate(currentAssignment.effdate)}</time>
              </p>
            ) : <p className={styles.muted}>No current assignment recorded.</p>}
            {assignmentError && <p className={styles.error} role="alert">{assignmentError}</p>}
            {(profile.gender !== undefined || profile.birthdate !== undefined) && <>
              <h2 className={profileStyles.personalHeading}>Personal details</h2>
              <dl className={profileStyles.details}>
                {profile.gender !== undefined && <div><dt>Gender</dt><dd>{profile.gender ?? "Not recorded"}</dd></div>}
                {profile.birthdate !== undefined && <div><dt>Birth date</dt><dd>{showDate(profile.birthdate)}</dd></div>}
              </dl>
            </>}
          </section>
          {canManageHistory && historyPermissions && <JobHistoryManager empno={profile.empno} permissions={historyPermissions} onHistoryChange={refreshCurrentAssignment} />}
        </>
      ) : null}
    </>
  );
}
