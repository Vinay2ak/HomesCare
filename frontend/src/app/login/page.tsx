import { Camera, Lock } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { LoginShowcase } from "@/components/auth/login-showcase";
import { Brand } from "@/components/brand";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh lg:h-dvh lg:min-h-[680px] lg:grid-cols-2 lg:gap-6 lg:p-5">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <header className="mx-auto flex w-full max-w-[560px] items-center justify-between lg:mx-0">
          <Brand />
          <Link href="/" className="rounded-md text-[15px] underline-offset-4 hover:underline">
            Back to home
          </Link>
        </header>

        <div className="relative mx-auto mt-6 h-40 w-full max-w-[560px] overflow-hidden rounded-2xl lg:hidden">
          <Image
            src="/homes/house.jpg"
            alt="A modern house with warm lights at dusk"
            fill
            sizes="(max-width: 600px) 100vw, 560px"
            loading="eager"
            className="object-cover"
          />
        </div>

        <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center py-8 lg:mx-0">
          <LoginForm />
        </div>

        <footer className="mx-auto flex w-full max-w-[560px] flex-wrap gap-x-8 gap-y-2 border-t pt-5 text-[15px] text-muted-foreground lg:mx-0">
          <span className="flex items-center gap-2">
            <Lock className="size-4" />
            Secure sign-in
          </span>
          <span className="flex items-center gap-2">
            <Camera className="size-4" />
            Photo proof before payment
          </span>
        </footer>
      </div>

      <LoginShowcase />
    </main>
  );
}
