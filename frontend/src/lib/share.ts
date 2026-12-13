import { toast } from "sonner";
import { pageLanguage } from "@/lib/language";
import { SITE_URL } from "@/lib/site";

export async function copyLink(url: string, confirmation: string) {
  try {
    await navigator.clipboard.writeText(url);
    toast.success(confirmation);
  } catch {
    // Browsers only allow copying on secure pages and with permission.
    toast(pageLanguage() === "hi" ? "यह लिंक कॉपी करें" : "Copy this link", {
      description: url,
      duration: 20_000,
    });
  }
}

export const sharePassport = (slug: string) =>
  copyLink(
    `${SITE_URL}/passport/${slug}`,
    pageLanguage() === "hi" ? "पासपोर्ट का लिंक कॉपी हो गया" : "Passport link copied",
  );
