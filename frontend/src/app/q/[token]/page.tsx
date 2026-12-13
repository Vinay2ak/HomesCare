import { QuoteLinkPage } from "@/components/quote-guest/quote-link-page";

export default async function Page({ params }: PageProps<"/q/[token]">) {
  const { token } = await params;
  return <QuoteLinkPage token={token} />;
}
