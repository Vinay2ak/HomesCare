"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Notice, WorkerShell } from "@/components/worker/worker-page";
import { lastJob } from "@/lib/proof-draft";

/** Opened from the home screen: go to the job this phone saw last. */
export default function LastJobPage() {
  const router = useRouter();
  useEffect(() => {
    const token = lastJob();
    if (token) router.replace(`/w/${encodeURIComponent(token)}`);
  }, [router]);
  return (
    <WorkerShell>{(text) => <Notice title={text.noJobTitle}>{text.noJob}</Notice>}</WorkerShell>
  );
}
