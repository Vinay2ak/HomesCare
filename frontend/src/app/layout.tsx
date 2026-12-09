import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { SITE_URL } from "@/lib/site";
import { Providers } from "./providers";
import "./globals.css";

// latin-ext holds the rupee sign, which --font-mono in globals.css also takes from Inter.
const inter = Inter({ variable: "--font-inter", subsets: ["latin", "latin-ext"] });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  // Link previews need absolute URLs.
  metadataBase: new URL(SITE_URL),
  title: { default: "HomeCare OS", template: "%s · HomeCare OS" },
  description: "Your home's repairs, warranties and payments in one place.",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "HomeCare", statusBarStyle: "default" },
  // Serial numbers and amounts are not phone numbers.
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#FAF9F6",
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${jakarta.variable} ${jetbrains.variable} antialiased`}
    >
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
