import styles from "@/components/ModuleWorkspace.module.css";
import tableStyles from "./Employees.module.css";
import Link from "next/link";

export interface EmployeeListItem {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  currentJob: string | null;
  department: string | null;
  sepdate?: string | null;
  is_deleted?: boolean;
  stamp?: string | null;
}

interface EmployeeTableProps {
  employees: EmployeeListItem[];
  canViewMetadata: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canRestore?: boolean;
  canAccessJobHistory?: boolean;
  busy?: boolean;
  onEdit?: (employee: EmployeeListItem, trigger: HTMLButtonElement) => void;
  onArchive?: (employee: EmployeeListItem, trigger: HTMLButtonElement) => void;
  onRestore?: (employee: EmployeeListItem, trigger: HTMLButtonElement) => void;
}

export default function EmployeeTable({
  employees,
  canViewMetadata,
  canEdit = false,
  canDelete = false,
  canRestore = false,
  canAccessJobHistory = false,
  busy = false,
  onEdit,
  onArchive,
  onRestore,
}: EmployeeTableProps) {
  return (
    <div className={styles.tableWrap} role="region" aria-label="Employee records" tabIndex={0}>
      <table className={`${styles.table} ${tableStyles.employeeTable}`}>
        <caption className={styles.srOnly}>Employees matching the current search and filters</caption>
        <thead>
          <tr>
            <th scope="col">Employee No.</th>
            <th scope="col">Employee</th>
            <th scope="col">Current Job</th>
            <th scope="col">Department</th>
            {canViewMetadata && <><th scope="col">Status</th><th scope="col">Stamp</th></>}
            <th scope="col"><span className={styles.srOnly}>Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {employees.map((employee) => (
            <tr key={employee.empno}>
              <th scope="row" data-label="Employee No.">{employee.empno}</th>
              <td data-label="Employee">{[employee.firstname, employee.lastname].filter(Boolean).join(" ") || "—"}</td>
              <td data-label="Current Job">{employee.currentJob ?? "—"}</td>
              <td data-label="Department">{employee.department ?? "—"}</td>
              {canViewMetadata && <>
                <td data-label="Status" className={employee.is_deleted ? styles.deleted : employee.sepdate ? styles.separated : undefined}>{employee.is_deleted ? "Inactive" : employee.sepdate ? "Separated" : "Active"}</td>
                <td data-label="Stamp" className={styles.muted}>{employee.stamp ?? "—"}</td>
              </>}
              <td data-label="Actions"><div className={`${styles.actions} ${tableStyles.rowActions}`}>
                <Link className={tableStyles.historyLink} href={`/employees/${encodeURIComponent(employee.empno)}`}>Profile</Link>
                {canAccessJobHistory && <Link className={tableStyles.historyLink} href={`/employees/${encodeURIComponent(employee.empno)}/jobs`}>Job History</Link>}
                {!employee.is_deleted && canEdit && onEdit && <button type="button" className={styles.smallButton} disabled={busy} aria-label={`Edit ${employee.empno}`} onClick={(event) => onEdit(employee, event.currentTarget)}>Edit</button>}
                {!employee.is_deleted && canDelete && onArchive && <button type="button" className={styles.danger} disabled={busy} aria-label={`Archive ${employee.empno}`} onClick={(event) => onArchive(employee, event.currentTarget)}>Archive</button>}
                {employee.is_deleted && canRestore && onRestore && <button type="button" className={styles.smallButton} disabled={busy} aria-label={`Restore ${employee.empno}`} onClick={(event) => onRestore(employee, event.currentTarget)}>Restore</button>}
              </div></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
