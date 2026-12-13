"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form";
import { Modal } from "@/components/modal";
import { ConsentBox } from "@/components/privacy/consent-box";
import { Button } from "@/components/ui/button";
import { ai, core, errorMessage } from "@/lib/api-client";
import { logOut } from "@/lib/auth";
import { agreedText } from "@/lib/privacy-text";
import { ownsHomes, reviewsQuotes } from "@/lib/roles";
import { saveFile } from "@/lib/save-file";
import { useLanguage, useText } from "@/lib/use-language";
import { useAuthStore } from "@/stores/auth-store";
import type { User } from "@/types/api";

/** Everything the privacy notice promises, next to the person's own details. */
export function PrivacySettings({ user }: { user: User }) {
  const t = useText();
  return (
    <section className="mt-10 max-w-xl">
      <h2 className="text-xl">{t("Privacy", "प्राइवेसी")}</h2>
      <div className="mt-4 divide-y rounded-xl border bg-card">
        {ownsHomes(user) && <HomeMedia user={user} />}
        <DownloadData />
        {/* A reviewer may have quotes waiting, so HomeCare closes these accounts. */}
        {!reviewsQuotes(user) && <DeleteAccount />}
      </div>
    </section>
  );
}

interface SettingProps {
  title: string;
  text: string;
  children: React.ReactNode;
}

function Setting({ title, text, children }: SettingProps) {
  return (
    <div className="px-5 py-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
      <div>
        <h3 className="font-sans text-[15px] font-medium tracking-normal">{title}</h3>
        <p className="mt-1 text-[15px] leading-6 text-muted-foreground">{text}</p>
      </div>
      <div className="mt-4 shrink-0 sm:mt-0">{children}</div>
    </div>
  );
}

function HomeMedia({ user }: { user: User }) {
  const t = useText();
  const [language] = useLanguage();
  const queryClient = useQueryClient();
  const setUser = useAuthStore((state) => state.setUser);
  const [isAsking, setAsking] = useState(false);
  const onSuccess = (changed: User) => {
    setUser(changed);
    setAsking(false);
    void queryClient.invalidateQueries({ queryKey: ["quotes"] });
  };
  const allow = useMutation({
    mutationFn: () =>
      core.post("/me/consents", { body: { kind: "HOME_MEDIA", ...agreedText(language) } }),
    onSuccess,
    onError: (error) => toast.error(errorMessage(error)),
  });
  const stop = useMutation({
    mutationFn: () => core.delete("/me/consents/home-media"),
    onSuccess,
  });
  const isAllowed = user.allows_home_media;
  return (
    <Setting
      title={t("Photos and videos from my home", "मेरे घर की फ़ोटो और वीडियो")}
      text={
        isAllowed
          ? t("Allowed, for checking repair quotes.", "कोटेशन जाँचने के लिए अनुमति दी हुई है।")
          : t("Not allowed. A Quote Check needs them.", "अनुमति नहीं है। कोटेशन चेक को इनकी ज़रूरत है।")
      }
    >
      <Button
        variant="outline"
        aria-disabled={allow.isPending}
        onClick={() => (isAllowed ? setAsking(true) : !allow.isPending && allow.mutate())}
      >
        {isAllowed ? t("Stop", "रोकें") : t("Allow", "अनुमति दें")}
      </Button>
      <Modal
        open={isAsking}
        onOpenChange={setAsking}
        title={t("Stop photos and videos?", "फ़ोटो और वीडियो रोकें?")}
        description={t(
          "The photos and videos of all your quote checks are deleted within about an hour, and open links for technicians stop working. Your quotes and verdicts stay.",
          "आपके सभी कोटेशन चेक की फ़ोटो और वीडियो लगभग एक घंटे में हट जाएँगे, और टेक्नीशियन के खुले लिंक बंद हो जाएँगे। कोटेशन और उनके नतीजे रहेंगे।",
        )}
      >
        <div className="grid gap-3">
          <FormError error={stop.error} />
          <Button
            variant="destructive"
            size="lg"
            aria-disabled={stop.isPending}
            onClick={() => !stop.isPending && stop.mutate()}
          >
            {stop.isPending
              ? t("Deleting…", "हट रहा है…")
              : t("Stop and delete them", "रोकें और हटाएँ")}
          </Button>
          <Button variant="outline" size="lg" onClick={() => setAsking(false)}>
            {t("Keep them", "रहने दें")}
          </Button>
        </div>
      </Modal>
    </Setting>
  );
}

function DownloadData() {
  const t = useText();
  const download = useMutation({
    mutationFn: async () => {
      const [records, files] = await Promise.all([core.get("/me/export"), ai.get("/me/export")]);
      saveFile("homecare-my-data.json", JSON.stringify({ ...records, ...files }, null, 2));
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <Setting
      title={t("Download my data", "मेरी जानकारी डाउनलोड करें")}
      text={t(
        "One file with everything we keep about you. Photo links in it work for 5 minutes.",
        "एक फ़ाइल जिसमें आपके बारे में रखी सारी जानकारी है। उसमें फ़ोटो के लिंक 5 मिनट चलते हैं।",
      )}
    >
      <Button
        variant="outline"
        aria-disabled={download.isPending}
        onClick={() => !download.isPending && download.mutate()}
      >
        {download.isPending ? t("Preparing…", "बन रही है…") : t("Download", "डाउनलोड")}
      </Button>
    </Setting>
  );
}

function DeleteAccount() {
  const t = useText();
  const [isAsking, setAsking] = useState(false);
  return (
    <Setting
      title={t("Delete my account", "मेरा खाता हटाएँ")}
      text={t("Your homes, quotes, photos and messages.", "आपके घर, कोटेशन, फ़ोटो और मैसेज।")}
    >
      <Button variant="outline" className="text-crimson" onClick={() => setAsking(true)}>
        {t("Delete", "हटाएँ")}
      </Button>
      <Modal
        open={isAsking}
        onOpenChange={setAsking}
        title={t("Delete your account?", "खाता हटाएँ?")}
        description={t(
          "This can't be undone. A running plan ends too; to ask about a refund, write to us first. We keep only amounts and dates for our accounts, without your name, number or address.",
          "इसे वापस नहीं किया जा सकता। चालू प्लान भी ख़त्म हो जाएगा; पैसे वापसी के बारे में पूछना हो, तो पहले हमें लिखें। हम अपने हिसाब के लिए सिर्फ़ रकम और तारीख़ रखते हैं, बिना आपके नाम, नंबर या पते के।",
        )}
      >
        <ConfirmDelete onCancel={() => setAsking(false)} />
      </Modal>
    </Setting>
  );
}

function ConfirmDelete({ onCancel }: { onCancel: () => void }) {
  const t = useText();
  const [isSure, setSure] = useState(false);
  const remove = useMutation({
    mutationFn: async () => {
      await core.delete("/me");
      // The account is gone whether or not this arrives.
      await logOut().catch(() => {});
      window.location.replace("/");
    },
  });
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!remove.isPending) remove.mutate();
      }}
    >
      <ConsentBox checked={isSure} onChange={setSure}>
        {t("Yes, delete everything for good.", "हाँ, सब कुछ हमेशा के लिए हटाएँ।")}
      </ConsentBox>
      <FormError error={remove.error} />
      <Button type="submit" variant="destructive" size="lg" aria-disabled={remove.isPending}>
        {remove.isPending ? t("Deleting…", "हट रहा है…") : t("Delete my account", "मेरा खाता हटाएँ")}
      </Button>
      <Button type="button" variant="outline" size="lg" onClick={onCancel}>
        {t("Keep my account", "खाता रहने दें")}
      </Button>
    </form>
  );
}
