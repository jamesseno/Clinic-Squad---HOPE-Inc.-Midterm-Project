import Link from "next/link";
import styles from "@/app/terms/Terms.module.css";

export default function AgreementLinks() {
  return (
    <>
      <Link className={styles.link} href="/terms" target="_blank" rel="noopener noreferrer">
        Terms and Agreements<span className="sr-only"> (opens in a new tab)</span>
      </Link>
      {" and "}
      <Link className={styles.link} href="/terms#privacy" target="_blank" rel="noopener noreferrer">
        Privacy Policy<span className="sr-only"> (opens in a new tab)</span>
      </Link>
    </>
  );
}
