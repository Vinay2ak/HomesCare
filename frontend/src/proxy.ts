import { type NextRequest, NextResponse } from "next/server";
import { API_ADDRESS } from "@/lib/api-address";

const isDev = process.env.NODE_ENV === "development";
// Where photos and videos are kept. Without it, any HTTPS address may show and take them.
const STORAGE = process.env.STORAGE_ORIGIN ?? (isDev ? "http://localhost:9000" : "https:");

/** What a page may load. A script runs only with the one-time number of its own page load. */
function contentPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    // React explains errors with eval, in development only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Animations write styles on elements, which a nonce cannot allow.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data: ${STORAGE}`,
    `media-src 'self' blob: ${STORAGE}`,
    `connect-src 'self' ${API_ADDRESS} ${STORAGE}${isDev ? " ws:" : ""}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function proxy(request: NextRequest) {
  const policy = contentPolicy(Buffer.from(crypto.randomUUID()).toString("base64"));
  // Next.js reads the number from the request and puts it on its own scripts.
  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|.*\\.(?:png|svg|jpg|json|ico)$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
