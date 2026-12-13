import type { Metadata } from "next";
import { LoginFrame } from "@/components/auth/login-frame";
import { LoginShowcase } from "@/components/auth/login-showcase";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:h-dvh lg:min-h-[680px] lg:grid-cols-2 lg:gap-6 lg:p-5">
      <LoginFrame />
      <LoginShowcase />
    </main>
  );
}
