import type { ReactNode } from "react";
import styles from "./LoadingIndicator.module.css";

export default function LoadingIndicator({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <div className={styles.status} role="status">
      <span className={styles.hourglass} aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
