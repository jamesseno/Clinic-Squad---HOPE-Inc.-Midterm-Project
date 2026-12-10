"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import LoadingIndicator from "@/components/LoadingIndicator";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import styles from "./SetPassword.module.css";

export default function SetPasswordPage() {
  return (
    <Suspense fallback={
      <main className={styles.page}>
        <LoadingIndicator>Checking your password link…</LoadingIndicator>
      </main>
    }>
      <PasswordLink />
    </Suspense>
  );
}

function PasswordLink() {
  const resetToken = useSearchParams().get("reset_token");
  return <PasswordForm key={resetToken ?? "invitation"} resetToken={resetToken} />;
}

function PasswordForm({ resetToken }: { resetToken: string | null }) {
  const isReset = resetToken !== null;
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (resetToken !== null) {
      const controller = new AbortController();
      const query = new URLSearchParams({ token: resetToken });
      void fetch(`/api/auth/reset/verify?${query}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (response) => {
          const result = (await response.json()) as { valid?: boolean; error?: string };
          if (!response.ok || !result.valid) {
            setMessage(result.error ?? "This reset link is invalid. Request a new link from Log in.");
            return;
          }
          setReady(true);
        })
        .catch(() => {
          if (!controller.signal.aborted) setMessage("Could not check this reset link. Reload to try again.");
        });
      return () => controller.abort();
    }

    const supabase = createSupabaseBrowserClient();
    supabase.auth.getSession().then(({ data, error }) => {
      if (error || !data.session) {
        setMessage("Open this page using the invitation link sent to your email.");
        return;
      }
      setReady(true);
    });
  }, [resetToken]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");

    if (password.length < 12) {
      setMessage("Choose a password with at least 12 characters.");
      return;
    }
    if (password !== confirmation) {
      setMessage("The passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      if (resetToken !== null) {
        const response = await fetch("/api/auth/reset/confirm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: resetToken, password, confirmPassword: confirmation }),
        });
        const result = (await response.json()) as {
          message?: string;
          error?: string;
          fieldErrors?: Record<string, string>;
        };
        if (!response.ok) {
          setMessage(Object.values(result.fieldErrors ?? {})[0] ?? result.error ?? "Could not reset your password.");
          return;
        }
        setMessage(result.message ?? "Password reset successfully. Sign in with your new password.");
      } else {
        const { error } = await createSupabaseBrowserClient().auth.updateUser({ password });
        if (error) {
          setMessage("We could not set your password. The link may have expired; contact an administrator for a new invitation.");
          return;
        }
        setMessage("Your password has been set successfully.");
      }
      setPassword("");
      setConfirmation("");
      setCompleted(true);
    } catch {
      setMessage("Could not save your password. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="set-password-title">
        <h1 id="set-password-title">{isReset ? "Reset your password" : "Set your password"}</h1>
        <p className={styles.intro}>
          {isReset
            ? "Choose a password with at least 12 characters, including uppercase, lowercase, and a number."
            : "This invitation is for one-time account setup. Choose a password of at least 12 characters."}
        </p>
        {ready && !completed ? (
          <form className={styles.form} onSubmit={handleSubmit}>
            <label className={styles.field}>
              New password
              <input
                autoComplete="new-password"
                minLength={12}
                onChange={(event) => setPassword(event.target.value)}
                required
                type="password"
                value={password}
              />
            </label>
            <label className={styles.field}>
              Confirm password
              <input
                autoComplete="new-password"
                minLength={12}
                onChange={(event) => setConfirmation(event.target.value)}
                required
                type="password"
                value={confirmation}
              />
            </label>
            <button className={styles.submit} disabled={submitting} type="submit">
              {submitting ? "Saving..." : isReset ? "Reset password" : "Set password"}
            </button>
          </form>
        ) : null}
        {message ? <p className={styles.message} role="status" aria-live="polite">{message}</p> : null}
        {completed || (isReset && !ready && message) ? <Link href="/#workspace-access">Back to Log in</Link> : null}
      </section>
    </main>
  );
}
