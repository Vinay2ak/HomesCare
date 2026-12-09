import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Add repair photos",
  // Installing from here gives the technician their job, not the homeowner's app.
  manifest: "/worker-manifest.json",
  // The address is a secret: keep it out of search engines and other sites' logs.
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function WorkerLayout({ children }: LayoutProps<"/w">) {
  return children;
}
