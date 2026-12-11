import { notFound } from "next/navigation";
import RegisterForm from "@/components/RegisterForm";

export default function RegisterEvidencePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main style={{ padding: "40px 20px" }}>
      <RegisterForm />
    </main>
  );
}
