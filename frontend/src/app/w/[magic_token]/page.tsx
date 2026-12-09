import { WorkerPage } from "@/components/worker/worker-page";

export default async function Page({ params }: PageProps<"/w/[magic_token]">) {
  const { magic_token } = await params;
  return <WorkerPage token={magic_token} />;
}
