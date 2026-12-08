"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Image from "next/image";
import ModuleWorkspace from "@/components/ModuleWorkspace";
import styles from "@/components/ModuleWorkspace.module.css";
import { maximumCompanyNameLength, maximumLogoBytes, type WorkspaceBranding } from "@/lib/workspace-branding";

export default function SettingsPage() {
  const [branding, setBranding] = useState<WorkspaceBranding>();
  return (
    <ModuleWorkspace section="System Settings" branding={branding} superadminOnly>
      <BrandingForm onSaved={setBranding} />
    </ModuleWorkspace>
  );
}

function BrandingForm({ onSaved }: { onSaved: (branding: WorkspaceBranding) => void }) {
  const [current, setCurrent] = useState<WorkspaceBranding>();
  const [companyName, setCompanyName] = useState("");
  const [removeLogo, setRemoveLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/settings", { signal: controller.signal });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? "Could not load System Settings.");
        setCurrent(body.branding);
        setCompanyName(body.branding.companyName);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load System Settings.");
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      const file = logoInput.current?.files?.[0];
      let logo: string | null | undefined;
      if (removeLogo) {
        logo = null;
      } else if (file) {
        if (!["image/png", "image/jpeg"].includes(file.type) || file.size > maximumLogoBytes) {
          throw new Error("Choose a PNG or JPEG logo up to 100 KB.");
        }
        logo = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Could not read the selected logo."));
          reader.readAsDataURL(file);
        });
      }

      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName, logo }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Could not save the settings.");
      setCurrent(body.branding);
      setCompanyName(body.branding.companyName);
      setRemoveLogo(false);
      if (logoInput.current) logoInput.current.value = "";
      onSaved(body.branding);
      setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className={styles.heading}>
        <div>
          <h1>System Settings</h1>
          <p>Set the company name and logo shown across the signed-in workspace.</p>
        </div>
      </div>
      <section className={styles.card} aria-labelledby="branding-title">
        <div className={styles.cardHeading}><h2 id="branding-title">Company branding</h2></div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {saved && <p className={styles.notice} role="status">Company branding saved.</p>}
        {current ? (
          <form className={styles.form} onSubmit={save}>
            <label className={styles.field}>
              Company name
              <input required maxLength={maximumCompanyNameLength} value={companyName} disabled={saving}
                onChange={(event) => { setCompanyName(event.target.value); setSaved(false); }} />
            </label>
            <label className={styles.field}>
              Company logo
              <input type="file" ref={logoInput} accept="image/png,image/jpeg" disabled={saving || removeLogo}
                aria-describedby="logo-formats" onChange={() => setSaved(false)} />
              <small id="logo-formats">PNG or JPEG up to 100 KB</small>
            </label>
            {current.logo && (
              <>
                <Image src={current.logo} alt="Current company logo" width={64} height={64} unoptimized
                  style={{ objectFit: "contain" }} />
                <label className={styles.checkLabel}>
                  <input type="checkbox" checked={removeLogo} disabled={saving}
                    onChange={(event) => { setRemoveLogo(event.target.checked); setSaved(false); }} />
                  Remove current logo
                </label>
              </>
            )}
            <div className={styles.formActions}>
              <button className={styles.primary} type="submit" disabled={saving}>{saving ? "Saving…" : "Save settings"}</button>
            </div>
          </form>
        ) : !error && <p className={styles.empty} role="status">Loading settings…</p>}
      </section>
    </>
  );
}
