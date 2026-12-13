import type { Metadata } from "next";
import { PrivacyNotice } from "@/components/privacy/privacy-notice";

export const metadata: Metadata = {
  title: "Privacy and complaints",
  description: "What HomeCare keeps about you, for how long, and how to take it back.",
};

export default function PrivacyPage() {
  return <PrivacyNotice />;
}
