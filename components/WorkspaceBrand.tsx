import Link from "next/link";
import Image from "next/image";
import { defaultWorkspaceBranding, type WorkspaceBranding } from "@/lib/workspace-branding";
import HopeMark from "./HopeMark";

export default function WorkspaceBrand({ branding = defaultWorkspaceBranding, className, markClassName }: {
  branding?: WorkspaceBranding;
  className: string;
  markClassName: string;
}) {
  const isHope = branding.companyName.trim().toLowerCase() === defaultWorkspaceBranding.companyName.toLowerCase();

  return (
    <Link className={className} href="/dashboard" aria-label={`${branding.companyName} dashboard`}>
      {!branding.logo && isHope ? <HopeMark className={markClassName} /> : (
        <span className={markClassName} aria-hidden="true">
          {branding.logo
            ? <Image src={branding.logo} alt="" width={32} height={32} unoptimized style={{ objectFit: "contain" }} />
            : branding.companyName[0].toUpperCase()}
        </span>
      )}
      <span>{branding.companyName}</span>
    </Link>
  );
}
