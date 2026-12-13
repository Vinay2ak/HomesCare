"use client";

import { Camera, Lock } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { LoginForm } from "@/components/auth/login-form";
import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { useBilingualPage, useText } from "@/lib/use-language";

/** Everything around the form that is read in the visitor's language. */
export function LoginFrame() {
  useBilingualPage();
  const t = useText();
  return (
    <div className="flex flex-col px-5 py-6 sm:px-10">
      <header className="mx-auto flex w-full max-w-[560px] items-center justify-between gap-4 lg:mx-0">
        <Link href="/" aria-label={t("HomeCare OS, home page", "HomeCare OS, मुख्य पेज")}>
          <Brand />
        </Link>
        <LanguageToggle small />
      </header>

      <div className="relative mx-auto mt-6 h-40 w-full max-w-[560px] overflow-hidden rounded-2xl lg:hidden">
        <Image
          src="/homes/house.jpg"
          alt={t("A modern house with warm lights at dusk", "शाम की रोशनी में एक घर")}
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
          {t("Secure sign-in", "सुरक्षित साइन इन")}
        </span>
        <span className="flex items-center gap-2">
          <Camera className="size-4" />
          {t("Photo proof before payment", "भुगतान से पहले फ़ोटो सबूत")}
        </span>
        <Link href="/privacy" className="rounded-md underline-offset-4 hover:underline">
          {t("Privacy", "प्राइवेसी")}
        </Link>
      </footer>
    </div>
  );
}
