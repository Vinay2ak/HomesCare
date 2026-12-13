"use client";

import { useMutation } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { BackButton, FieldError, StepHeading } from "@/components/auth/step";
import { Button } from "@/components/ui/button";
import { ApiError, core, errorMessage } from "@/lib/api-client";
import type { TokenResponse, TwoStepTicket } from "@/types/api";
import { OTP_LENGTH, OtpInput } from "./otp-input";

interface TwoStepProps {
  ticket: TwoStepTicket;
  onLogin: (session: TokenResponse) => void;
  onBack: () => void;
}

/** Staff only: a code from an authenticator app. The first time, it also sets the app up. */
export function TwoStep({ ticket, onLogin, onBack }: TwoStepProps) {
  const [code, setCode] = useState("");
  const finish = useMutation({
    mutationFn: (value: string) =>
      core.post("/auth/two-step", { body: { ticket: ticket.ticket, code: value } }),
    onSuccess: onLogin,
    onError: () => setCode(""),
  });
  const busy = finish.isPending || finish.isSuccess;
  const hasEnded = finish.error instanceof ApiError && finish.error.errorCode === "TWO_STEP_ENDED";

  function submit(value: string) {
    if (!busy && value.length === OTP_LENGTH) finish.mutate(value);
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit(code);
      }}
    >
      <BackButton onClick={onBack}>Start again</BackButton>
      {ticket.secret && ticket.app_address ? (
        <>
          <StepHeading title="Protect your account">
            You can see other people&apos;s quotes, so a text message is not enough. Scan this with
            an authenticator app, such as Google Authenticator.
          </StepHeading>
          <div className="mb-8 flex flex-wrap items-center gap-6">
            <div className="rounded-xl border bg-white p-4">
              <QRCodeSVG value={ticket.app_address} size={156} title="QR code for the app" />
            </div>
            <div className="min-w-0 flex-1 basis-48">
              <p className="text-[15px] leading-6 text-muted-foreground">
                On this phone?{" "}
                <a
                  href={ticket.app_address}
                  className="font-medium text-foreground underline underline-offset-4"
                >
                  Open the app
                </a>
                , or type this key into it:
              </p>
              <p className="figure mt-2 text-[15px] leading-7 select-all [word-spacing:0.2em]">
                {ticket.secret.match(/.{1,4}/g)?.join(" ")}
              </p>
            </div>
          </div>
        </>
      ) : (
        <StepHeading title="One more step">
          Open your authenticator app and enter the code it shows for HomeCare.
        </StepHeading>
      )}
      <label htmlFor="app-code" className={ticket.secret ? "mb-2 block font-medium" : "sr-only"}>
        Code from the app
      </label>
      <OtpInput
        id="app-code"
        value={code}
        onChange={(value) => {
          setCode(value);
          if (value && finish.isError) finish.reset();
        }}
        onComplete={submit}
        disabled={busy}
        invalid={finish.isError}
        describedBy="app-code-error"
      />
      <FieldError id="app-code-error">{finish.error && errorMessage(finish.error)}</FieldError>
      {hasEnded ? (
        <Button type="button" size="lg" className="mt-6 w-full" onClick={onBack}>
          Start again
        </Button>
      ) : (
        <Button
          type="submit"
          size="lg"
          className="mt-6 w-full"
          disabled={code.length < OTP_LENGTH && !busy}
          aria-disabled={busy}
        >
          {busy ? "Checking…" : "Sign in"}
        </Button>
      )}
      <p className="mt-5 text-sm leading-5 text-muted-foreground">
        Lost the phone with the app? Ask HomeCare to reset this step.
      </p>
    </form>
  );
}
