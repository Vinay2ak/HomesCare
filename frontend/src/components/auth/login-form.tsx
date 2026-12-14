"use client";

import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useState } from "react";
import { DemoAccess } from "@/components/auth/demo-access";
import { BackButton, FieldError, StepHeading } from "@/components/auth/step";
import { TwoStep } from "@/components/auth/two-step";
import { Button } from "@/components/ui/button";
import { core, errorMessage } from "@/lib/api-client";
import { destinationAfterLogin, startSession } from "@/lib/auth";
import type { Text } from "@/lib/language";
import { COUNTRIES, formatPhone, toE164 } from "@/lib/phone";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";
import type { TokenResponse, TwoStepTicket } from "@/types/api";
import { OTP_LENGTH, OtpInput } from "./otp-input";

const RESEND_SECONDS = 30;

type OnLogin = (session: TokenResponse) => void;
/** Families are in after the code. Staff get a ticket for one more step. */
type OnCode = (answer: TokenResponse | TwoStepTicket) => void;

// Both send the same code: the backend creates an account for a number it does not know.
const MODES = {
  signIn: {
    tab: { en: "Sign in", hi: "साइन इन" },
    title: { en: "Welcome back", hi: "फिर से स्वागत है" },
    text: {
      en: "Sign in to your home. We'll text you a code to confirm your number.",
      hi: "अपने घर में साइन इन करें। नंबर पक्का करने के लिए हम आपको कोड भेजेंगे।",
    },
  },
  signUp: {
    tab: { en: "Sign up", hi: "नया खाता" },
    title: { en: "Start your record", hi: "अपना रिकॉर्ड शुरू करें" },
    text: {
      en: "Create your account with your mobile number. We'll text you a code to confirm it.",
      hi: "अपने मोबाइल नंबर से खाता बनाएँ। उसे पक्का करने के लिए हम आपको कोड भेजेंगे।",
    },
  },
} satisfies Record<string, Record<"tab" | "title" | "text", Text>>;
type Mode = keyof typeof MODES;

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const t = useText();
  return (
    <div
      role="group"
      aria-label={t("Sign in or sign up", "साइन इन या नया खाता")}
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
          {t(MODES[key].tab)}
        </button>
      ))}
    </div>
  );
}

/** For a visitor who is still signed in, so that they need no new code. */
function OtherWayIn({ onLogin }: { onLogin: OnLogin }) {
  const router = useRouter();
  const t = useText();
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
        <span className="truncate">
          {t("Continue as", "इस नाम से जारी रखें:")} {user.full_name ?? formatPhone(user.phone)}
        </span>
      </Button>
    );
  }
  if (process.env.NODE_ENV !== "development") return null;
  return <DemoAccess onLogin={onLogin} />;
}

export function LoginForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("signIn");
  const [country, setCountry] = useState<string>(COUNTRIES[0].code);
  const [number, setNumber] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [ticket, setTicket] = useState<TwoStepTicket | null>(null);

  function finish(session: TokenResponse) {
    startSession(session);
    router.replace(destinationAfterLogin());
  }

  const requestCode = useMutation({
    mutationFn: (phone: string) => core.post("/auth/request-otp", { body: { phone } }),
    onSuccess: (_, phone) => setSentTo(phone),
  });

  function startAgain() {
    requestCode.reset();
    setTicket(null);
    setSentTo(null);
  }

  const step = ticket ? "app" : sentTo ? "code" : "phone";
  const side = step === "phone" ? -16 : 16;
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={step}
        initial={{ opacity: 0, x: side }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -side }}
        transition={{ duration: 0.16, ease: "easeOut" }}
      >
        {ticket ? (
          <TwoStep ticket={ticket} onLogin={finish} onBack={startAgain} />
        ) : sentTo ? (
          <CodeStep
            onCode={(answer) => ("ticket" in answer ? setTicket(answer) : finish(answer))}
            phone={sentTo}
            devOtp={requestCode.data?.dev_otp ?? null}
            resending={requestCode.isPending}
            resendError={requestCode.error}
            onResend={() => requestCode.mutate(sentTo)}
            onBack={startAgain}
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
  const t = useText();
  const [incomplete, setIncomplete] = useState(false);
  const message = incomplete
    ? t("Enter your full mobile number.", "पूरा मोबाइल नंबर लिखें।")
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
      <StepHeading title={t(MODES[mode].title)}>{t(MODES[mode].text)}</StepHeading>

      <label htmlFor="phone" className="mb-2 block text-sm font-medium">
        {t("Mobile number", "मोबाइल नंबर")}
      </label>
      <div
        className={`flex h-12 rounded-lg border bg-card transition-colors focus-within:border-foreground focus-within:ring-1 focus-within:ring-foreground ${message ? "border-crimson" : "border-input"}`}
      >
        <div className="relative flex items-center border-r border-border">
          <select
            aria-label={t("Country", "देश")}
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
        {pending ? t("Sending code…", "कोड भेज रहे हैं…") : t("Continue", "आगे बढ़ें")}
      </Button>
      <OtherWayIn onLogin={onLogin} />
    </form>
  );
}

interface CodeStepProps {
  onCode: OnCode;
  phone: string;
  devOtp: string | null;
  resending: boolean;
  resendError: Error | null;
  onResend: () => void;
  onBack: () => void;
}

function CodeStep({
  onCode,
  phone,
  devOtp,
  resending,
  resendError,
  onResend,
  onBack,
}: CodeStepProps) {
  const t = useText();
  const [code, setCode] = useState("");
  const verify = useMutation({
    mutationFn: (otp: string) =>
      core.post("/auth/verify-otp", { body: { phone, otp, role: "homeowner" } }),
    onSuccess: onCode,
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
      <BackButton onClick={onBack}>{t("Change number", "नंबर बदलें")}</BackButton>
      <StepHeading title={t("Enter your code", "कोड लिखें")}>
        {t("Sent to", "इस नंबर पर भेजा है:")}{" "}
        <span className="figure text-foreground">{formatPhone(phone)}</span>
      </StepHeading>

      <label htmlFor="otp" className="sr-only">
        {t("6-digit code", "6 अंकों का कोड")}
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
        {busy ? t("Checking…", "जाँच रहे हैं…") : t("Verify", "जाँचें")}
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
        {/* The backend sends it only while no SMS provider is connected. */}
        {devOtp && (
          <span className="text-muted-foreground">
            {t("Demo code:", "डेमो कोड:")} <span className="figure select-all">{devOtp}</span>
          </span>
        )}
      </div>
    </form>
  );
}

function ResendButton({ pending, onResend }: { pending: boolean; onResend: () => void }) {
  const t = useText();
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (secondsLeft === 0) return;
    const timer = setTimeout(() => setSecondsLeft(secondsLeft - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  if (secondsLeft > 0) {
    return (
      <span className="text-muted-foreground">
        {t("Resend in", "फिर से भेजें:")} <span className="figure">{secondsLeft}s</span>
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
      {t("Resend code", "कोड फिर से भेजें")}
    </button>
  );
}
