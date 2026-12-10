import Image from "next/image";

export default function HopeMark({ className = "brand-mark" }: { className?: string }) {
  return (
    <span className={className} aria-hidden="true">
      <Image src="/hope-mark.webp" alt="" width={42} height={42} unoptimized
        style={{ display: "block", width: "100%", height: "100%", borderRadius: "26%" }} />
    </span>
  );
}
