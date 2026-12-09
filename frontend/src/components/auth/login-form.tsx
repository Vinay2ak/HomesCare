"use client";

import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { core, errorMessage } from "@/lib/api-client";
import { destinationAfterLogin, startSession } from "@/lib/auth";
import { COUNTRIES, formatPhone, toE164 } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import type { TokenResponse } from "@/types/api";
import { OTP_LENGTH, OtpInput } from "./otp-input";

const RESEND_SECONDS = 30;

const DEMO_PHONE = "+12025550143";

type OnLogin = (session: TokenResponse) => void;

// Both send the same code: the backend creates an account for a number it does not know.
const MODES = {
  signIn: {
    tab: "Sign in",
    title: "Welcome back",
    text: "Sign in to your home. We'll text you a code to confirm your number.",
  },
  signUp: {
    tab: "Sign up",
    title: "Start your record",
    text: "Create your account with your mobile number. We'll text you a code to confirm it.",
  },
};
type Mode = keyof typeof MODES;

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div
      role="group"
      aria-label="Sign in or sign up"
      className="mb-6 grid w-full max-w-64 grid-cols-2 gap-1 rounded-xl border bg-secondary p-1"
    >
      {(Object.keys(MODES) as Mode[]).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === mode}
          onClick={() => onChange(key)}
          className={cn(
            "h-10 rounded-lg border text-sm font-medium transition-colors",
            key === mode
              ? "bg-card"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {MODES[key].tab}
        </button>
      ))}
    </div>
  );
}

/** For a visitor who is still signed in, so that they need no new code. */
function OtherWayIn({ onLogin }: { onLogin: OnLogin }) {
  const router = useRouter();
  const { status, user } = useAuthStore();
  if (status === "restoring") return <div className="mt-3 h-12" />;
  if (user) {
    return (
      <Button
        type="button"
        variant="outline"
        size="lg"
        className="mt-3 w-full"
        onClick={() => router.push(destinationAfterLogin())}
      >
        <span className="truncate">Continue as {user.full_name ?? formatPhone(user.phone)}</span>
      </Button>
    );
  }
  return process.env.NODE_ENV === "development" ? <DemoAccess onLogin={onLogin} /> : null;
}

/** Signs in as the seeded homeowner. Needs the code that only a development backend returns. */
function DemoAccess({ onLogin }: { onLogin: OnLogin }) {
  const demo = useMutation({
    mutationFn: async () => {
      const { dev_otp } = await core.post("/auth/request-otp", { body: { phone: DEMO_PHONE } });
      if (!dev_otp) throw new Error("The backend is not in development mode.");
      return core.post("/auth/verify-otp", {
        body: { phone: DEMO_PHONE, otp: dev_otp, role: "homeowner" },
      });
    },
    onSuccess: onLogin,
  });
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
        {busy ? "Opening demo…" : "Demo homeowner access"}
      </Button>
      <FieldError id="demo-error">{demo.error && errorMessage(demo.error)}</FieldError>
    </>
  );
}

export function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signIn");
  const [country, setCountry] = useState<string>(COUNTRIES[0].code);
  const [number, setNumber] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);

  function finish(session: TokenResponse) {
    startSession(session);
    router.replace(destinationAfterLogin());
  }

  const requestCode = useMutation({
    mutationFn: (phone: string) => core.post("/auth/request-otp", { body: { phone } }),
    onSuccess: (_, phone) => setSentTo(phone),
  });

  const step = sentTo ? "code" : "phone";
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={step}
        initial={{ opacity: 0, x: step === "code" ? 16 : -16 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: step === "code" ? -16 : 16 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
      >
        {sentTo ? (
          <CodeStep
            onLogin={finish}
            phone={sentTo}
            devOtp={requestCode.data?.dev_otp ?? null}
            resending={requestCode.isPending}
            resendError={requestCode.error}
            onResend={() => requestCode.mutate(sentTo)}
            onBack={() => {
              requestCode.reset();
              setSentTo(null);
            }}
          />
        ) : (
          <PhoneStep
            mode={mode}
            onModeChange={setMode}
            onLogin={finish}
            country={country}
            onCountryChange={setCountry}
            number={number}
            onNumberChange={(value) => {
              setNumber(value);
              if (requestCode.isError) requestCode.reset();
            }}
            pending={requestCode.isPending}
            error={requestCode.error}
            onSubmit={(phone) => requestCode.mutate(phone)}
          />
        )}
      </motion.div>
    </AnimatePresence>
  );
}

function StepHeading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-[40px] leading-[1.1] sm:text-[clamp(3rem,8vh,4rem)]">{title}</h1>
      <p className="mt-6 border-t pt-6 text-lg leading-7 text-muted-foreground">{children}</p>
    </div>
  );
}

function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-2.5 text-sm text-crimson empty:hidden">
      {children}
    </p>
  );
}

interface PhoneStepProps {
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  onLogin: OnLogin;
  country: string;
  onCountryChange: (code: string) => void;
  number: string;
  onNumberChange: (number: string) => void;
  pending: boolean;
  error: Error | null;
  onSubmit: (phone: string) => void;
}

function PhoneStep({
  mode,
  onModeChange,
  onLogin,
  country,
  onCountryChange,
  number,
  onNumberChange,
  pending,
  error,
  onSubmit,
}: PhoneStepProps) {
  const [incomplete, setIncomplete] = useState(false);
  const message = incomplete
    ? "Enter your full mobile number."
    : error
      ? errorMessage(error)
      : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const phone = toE164(country, number);
    setIncomplete(!phone);
    if (phone) onSubmit(phone);
  }

  return (
    <form onSubmit={submit} noValidate>
      <ModeSwitch mode={mode} onChange={onModeChange} />
      <StepHeading title={MODES[mode].title}>{MODES[mode].text}</StepHeading>

      <label htmlFor="phone" className="mb-2 block text-sm font-medium">
        Mobile number
      </label>
      <div
        className={`flex h-12 rounded-lg border bg-card transition-colors focus-within:border-foreground focus-within:ring-1 focus-within:ring-foreground ${message ? "border-crimson" : "border-input"}`}
      >
        <div className="relative flex items-center border-r border-border">
          <select
            aria-label="Country"
            value={country}
            onChange={(event) => onCountryChange(event.target.value)}
            className="absolute inset-0 w-full cursor-pointer appearance-none opacity-0"
          >
            {COUNTRIES.map(({ code, name }) => (
              <option key={code} value={code}>
                {name} ({code})
              </option>
            ))}
          </select>
          <span aria-hidden className="figure pointer-events-none flex items-center gap-1 px-3">
            {country}
            <ChevronDown className="size-4 text-muted-foreground" />
          </span>
        </div>
        <input
          id="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          autoFocus
          value={number}
          onChange={(event) => {
            setIncomplete(false);
            onNumberChange(event.target.value);
          }}
          aria-invalid={message !== null}
          aria-describedby="phone-error"
          className="figure w-full min-w-0 rounded-r-lg bg-transparent px-3 text-base outline-none"
        />
      </div>
      <FieldError id="phone-error">{message}</FieldError>

      <Button type="submit" size="lg" className="mt-6 w-full" aria-disabled={pending}>
        {pending ? "Sending code…" : "Continue"}
      </Button>
      <OtherWayIn onLogin={onLogin} />
    </form>
  );
}

interface CodeStepProps {
  onLogin: OnLogin;
  phone: string;
  devOtp: string | null;
  resending: boolean;
  resendError: Error | null;
  onResend: () => void;
  onBack: () => void;
}

function CodeStep({
  onLogin,
  phone,
  devOtp,
  resending,
  resendError,
  onResend,
  onBack,
}: CodeStepProps) {
  const [code, setCode] = useState("");
  const verify = useMutation({
    mutationFn: (otp: string) =>
      core.post("/auth/verify-otp", { body: { phone, otp, role: "homeowner" } }),
    onSuccess: onLogin,
    onError: () => setCode(""),
  });
  // Stay busy after success, until the next page replaces this one.
  const busy = verify.isPending || verify.isSuccess;
  const error = verify.error ?? resendError;

  function submit(otp: string) {
    if (!busy && otp.length === OTP_LENGTH) verify.mutate(otp);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <button
        type="button"
        onClick={onBack}
        className="-mt-1 mb-5 -ml-1 inline-flex items-center gap-1.5 rounded-md p-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Change number
      </button>
      <StepHeading title="Enter your code">
        Sent to <span className="figure text-foreground">{formatPhone(phone)}</span>
      </StepHeading>

      <label htmlFor="otp" className="sr-only">
        6-digit code
      </label>
      <OtpInput
        id="otp"
        value={code}
        onChange={(value) => {
          setCode(value);
          if (value && verify.isError) verify.reset();
        }}
        onComplete={submit}
        disabled={busy}
        invalid={verify.isError}
        describedBy="otp-error"
      />
      <FieldError id="otp-error">{error && errorMessage(error)}</FieldError>

      <Button
        type="submit"
        size="lg"
        className="mt-6 w-full"
        disabled={code.length < OTP_LENGTH && !busy}
        aria-disabled={busy}
      >
        {busy ? "Checking…" : "Verify"}
      </Button>

      <div className="mt-5 flex min-h-6 items-center justify-between gap-4 text-sm">
        <ResendButton
          pending={resending}
          onResend={() => {
            setCode("");
            verify.reset();
            onResend();
          }}
        />
        {process.env.NODE_ENV === "development" && devOtp && (
          <span className="text-muted-foreground">
            Dev OTP: <span className="figure select-all">{devOtp}</span>
          </span>
        )}
      </div>
    </form>
  );
}

function ResendButton({ pending, onResend }: { pending: boolean; onResend: () => void }) {
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  if (secondsLeft > 0) {
    return (
      <span className="text-muted-foreground">
        Resend in <span className="figure">{secondsLeft}s</span>
      </span>
    );
  }
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        setSecondsLeft(RESEND_SECONDS);
        onResend();
      }}
      className="rounded-md font-medium underline underline-offset-4 disabled:opacity-50"
    >
      Resend code
    </button>
  );
}
