"use client";

import { useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { ConsentBox } from "@/components/privacy/consent-box";
import { Button } from "@/components/ui/button";
import { core, errorMessage } from "@/lib/api-client";
import { logOut } from "@/lib/auth";
import { agreedText, PRIVACY_TEXT } from "@/lib/privacy-text";
import { useBilingualPage, useText } from "@/lib/use-language";
import { useAuthStore } from "@/stores/auth-store";

/** Shown once after signing in, and again only when the notice changes. */
export function NoticeGate() {
  const language = useBilingualPage();
  const t = useText();
  const setUser = useAuthStore((state) => state.setUser);
  const [isTicked, setTicked] = useState(false);
  const agree = useMutation({
    mutationFn: () =>
      core.post("/me/consents", { body: { kind: "NOTICE", ...agreedText(language) } }),
    onSuccess: setUser,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const leave = useMutation({
    mutationFn: logOut,
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <main className="mx-auto max-w-xl px-5 pt-6 pb-16 md:pt-12">
      <header className="flex items-center justify-between gap-4">
        <Brand />
        <LanguageToggle />
      </header>
      <h1 className="mt-10 text-[32px] leading-[1.15] md:text-[40px]">
        {t("Before you start", "शुरू करने से पहले")}
      </h1>
      <p className="mt-3 text-lg leading-7 text-muted-foreground">
        {t("What we do with your details, in short.", "आपकी जानकारी का हम क्या करते हैं, संक्षेप में।")}
      </p>
      <ul className="mt-7 grid gap-4 border-t pt-7">
        {PRIVACY_TEXT[language].short.map((point, index) => (
          <motion.li
            key={index}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.22, delay: 0.06 * index, ease: "easeOut" }}
            className="flex gap-3 text-[17px] leading-7"
          >
            <Check className="mt-1 size-5 shrink-0 text-forest [stroke-width:2.25]" />
            {point}
          </motion.li>
        ))}
      </ul>
      <Link
        href="/privacy"
        target="_blank"
        className="mt-6 inline-block rounded-md py-1 text-[15px] font-medium underline underline-offset-4"
      >
        {t("Read the full notice", "पूरा नोटिस पढ़ें")}
      </Link>
      <form
        className="mt-6 grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!agree.isPending) agree.mutate();
        }}
      >
        <ConsentBox checked={isTicked} onChange={setTicked}>
          {t(
            "I have read this, I am 18 or older, and I agree that HomeCare may keep and use my details this way.",
            "मैंने यह पढ़ लिया है, मेरी उम्र 18 साल या ज़्यादा है, और मैं मंज़ूर करता/करती हूँ कि HomeCare मेरी जानकारी इस तरह रखे और इस्तेमाल करे।",
          )}
        </ConsentBox>
        <Button type="submit" size="lg" aria-disabled={agree.isPending}>
          {agree.isPending ? t("Saving…", "सेव हो रहा है…") : t("Agree and continue", "मंज़ूर है, आगे बढ़ें")}
        </Button>
        <Button
          type="button"
          size="lg"
          variant="outline"
          disabled={leave.isPending}
          onClick={() => leave.mutate()}
        >
          {t("No, log me out", "नहीं, लॉग आउट करें")}
        </Button>
      </form>
    </main>
  );
}
