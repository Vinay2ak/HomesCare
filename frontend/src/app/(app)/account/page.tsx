"use client";

import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageHeading } from "@/components/page";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api-client";
import { logOut } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { useAuthStore } from "@/stores/auth-store";
import type { User } from "@/types/api";

const ROLE_NAMES: Record<User["role"], string> = {
  homeowner: "Homeowner",
  tenant: "Tenant",
  technician: "Technician",
  admin: "HomeCare support",
};

export default function AccountPage() {
  const user = useAuthStore((state) => state.user);
  const leave = useMutation({
    mutationFn: logOut,
    onError: (error) => toast.error(errorMessage(error)),
  });
  if (!user) return null; // For the moment between logging out and leaving the page.

  return (
    <>
      <PageHeading title="Account" />
      <dl className="max-w-xl divide-y rounded-xl border bg-card">
        {user.full_name && <Row label="Name">{user.full_name}</Row>}
        <Row label="Mobile number">
          <span className="figure">{formatPhone(user.phone)}</span>
        </Row>
        <Row label="Account type">{ROLE_NAMES[user.role]}</Row>
        <Row label="Joined">{formatDate(user.created_at)}</Row>
      </dl>
      <Button
        variant="outline"
        className="mt-6"
        disabled={leave.isPending}
        onClick={() => leave.mutate()}
      >
        {leave.isPending ? "Logging out" : "Log out"}
      </Button>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 px-5 py-4 text-[15px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
