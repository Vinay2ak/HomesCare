"use client";

import { useMutation } from "@tanstack/react-query";
import { FieldError } from "@/components/auth/step";
import { Button } from "@/components/ui/button";
import { core, errorMessage } from "@/lib/api-client";
import { demoCodes } from "@/lib/demo-code";
import type { TokenResponse } from "@/types/api";

// Seeded by the backend's scripts/seed_demo.py.
const DEMO_USERS = [
  { phone: "+12025550143", label: "Demo homeowner access" },
  { phone: "+910000000106", label: "Demo reviewer access" },
  { phone: "+910000000103", label: "Demo admin access" },
];

async function signInAs(phone: string): Promise<TokenResponse> {
  const { dev_otp } = await core.post("/auth/request-otp", { body: { phone } });
  if (!dev_otp) throw new Error("The backend is not in development mode.");
  const first = await core.post("/auth/verify-otp", {
    // The role is only for a number that is new.
    body: { phone, otp: dev_otp, role: "homeowner" },
  });
  if (!("ticket" in first)) return first;
  let failure: unknown;
  for (const code of await demoCodes()) {
    try {
      return await core.post("/auth/two-step", { body: { ticket: first.ticket, code } });
    } catch (error) {
      failure = error; // Used in the last minute. The next one may still work.
    }
  }
  throw failure;
}

/** Signs in as a seeded person. Needs the code that only a development backend returns. */
export function DemoAccess({ onLogin }: { onLogin: (session: TokenResponse) => void }) {
  return DEMO_USERS.map((demo) => <DemoButton key={demo.phone} {...demo} onLogin={onLogin} />);
}

interface DemoButtonProps {
  phone: string;
  label: string;
  onLogin: (session: TokenResponse) => void;
}

function DemoButton({ phone, label, onLogin }: DemoButtonProps) {
  const demo = useMutation({ mutationFn: () => signInAs(phone), onSuccess: onLogin });
  const busy = demo.isPending || demo.isSuccess;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="mt-3 w-full"
        aria-disabled={busy}
        onClick={() => !busy && demo.mutate()}
      >
        {busy ? "Opening demo…" : label}
      </Button>
      <FieldError id={`demo-error-${phone}`}>{demo.error && errorMessage(demo.error)}</FieldError>
    </>
  );
}
