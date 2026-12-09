import type { Metadata } from "next";
import Link from "next/link";
import styles from "./Terms.module.css";

export const metadata: Metadata = {
  title: "Terms and Agreements | Hope, Inc.",
  description: "Read the workspace terms and privacy notice before creating a Hope account.",
};

export default function TermsPage() {
  return (
    <main className={styles.page}>
      <Link className={styles.link} href="/">Back to Hope</Link>
      <article className={styles.document}>
        <h1>Terms and Agreements</h1>
        <p>
          These terms apply when you request an account or use the Hope workspace.
        </p>

        <section aria-labelledby="account-access">
          <h2 id="account-access">Account access</h2>
          <p>
            Provide accurate information when you register. Your account request
            remains pending until a workspace administrator approves it. Your
            assigned role and permissions determine what you can access.
          </p>
        </section>

        <section aria-labelledby="acceptable-use">
          <h2 id="acceptable-use">Acceptable use</h2>
          <ul>
            <li>Use the workspace for work authorized by your organization.</li>
            <li>Keep your password private and use your own account.</li>
            <li>Access, change, and share workspace records only as authorized.</li>
            <li>Tell your workspace administrator if you suspect unauthorized access.</li>
          </ul>
        </section>

        <section aria-labelledby="privacy">
          <h2 id="privacy">Privacy Policy</h2>
          <p>
            Registration asks for your name, email address, and password. Your
            phone number is optional. The workspace uses your registration
            details to create and review your account, and Supabase Auth handles
            your credentials for sign-in.
          </p>
          <p>
            Authorized workspace administrators can review account information
            and manage access. The workspace logs certain changes, such as
            permission updates, for auditing.
          </p>
          <p>
            Contact your workspace administrator with privacy questions or to
            request an update to your account information.
          </p>
        </section>
      </article>
    </main>
  );
}
