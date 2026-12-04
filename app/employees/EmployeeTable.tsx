import styles from "@/components/ModuleWorkspace.module.css";
import tableStyles from "./Employees.module.css";

export interface EmployeeListItem {
  empno: string;
  firstname: string | null;
  lastname: string | null;
  currentJob: string | null;
  department: string | null;
  is_deleted?: boolean;
  stamp?: string | null;
}

interface EmployeeTableProps {
  employees: EmployeeListItem[];
  canViewMetadata: boolean;
  canEdit?: boolean;
  onEdit?: (employee: EmployeeListItem, trigger: HTMLButtonElement) => void;
}

export default function EmployeeTable({ employees, canViewMetadata, canEdit = false, onEdit }: EmployeeTableProps) {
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
            {canEdit && <th scope="col"><span className={styles.srOnly}>Actions</span></th>}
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
                <td data-label="Status" className={employee.is_deleted ? styles.deleted : undefined}>{employee.is_deleted ? "Inactive" : "Active"}</td>
                <td data-label="Stamp" className={styles.muted}>{employee.stamp ?? "—"}</td>
              </>}
              {canEdit && <td data-label="Actions">{!employee.is_deleted && onEdit && (
                <button type="button" className={styles.smallButton} aria-label={`Edit ${employee.empno}`} onClick={(event) => onEdit(employee, event.currentTarget)}>Edit</button>
              )}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
