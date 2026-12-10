"use client";

import { useId, useState, type FormEvent } from "react";

export default function SignupEmailVerification({ email }: { email: string }) {
  const codeId = useId();
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);

  async function requestCodeAction(action: "verify" | "resend", code?: string) {
    setBusy(true);
    setFailed(false);
    setMessage("");
    try {
      const response = await fetch("/api/auth/register/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, email, code }),
      });
      const result = await response.json() as { message?: string; error?: string };
      if (!response.ok) {
        setFailed(true);
        setMessage(result.error ?? "Could not verify your email. Please try again.");
        return;
      }
      if (action === "verify") setVerified(true);
      setMessage(result.message ?? "");
    } catch {
      setFailed(true);
      setMessage("Could not reach the verification service. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = new FormData(event.currentTarget).get("code");
    if (typeof code === "string") void requestCodeAction("verify", code.trim());
  }

  return (
    <>
      {!verified && (
        <>
          <p className="auth-intro">Enter the six-digit code sent to <strong>{email}</strong>.</p>
          <form className="auth-form" onSubmit={verify}>
            <label className="field-label" htmlFor={codeId}>Verification code</label>
            <div className="input-wrap">
              <input
                id={codeId}
                name="code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                disabled={busy}
              />
            </div>
            <button className="button button-primary auth-submit" disabled={busy} type="submit">
              Verify email
            </button>
          </form>
          <p className="auth-switch">
            Didn’t get a code?{" "}
            <button disabled={busy} type="button" onClick={() => void requestCodeAction("resend")}>
              Send a new code
            </button>
          </p>
        </>
      )}
      {message && (
        <p className={`form-message is-visible${failed ? " is-error" : ""}`} role={failed ? "alert" : "status"}>
          {message}
        </p>
      )}
    </>
  );
}
