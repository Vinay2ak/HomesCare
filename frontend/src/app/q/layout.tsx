import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Add the AC repair quote",
  // The address is a secret: keep it out of search engines and other sites' logs.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function QuoteLinkLayout({ children }: LayoutProps<"/q">) {
  return children;
}
