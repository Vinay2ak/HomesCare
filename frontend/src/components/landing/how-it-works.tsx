import { Check, Minus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Reveal } from "./reveal";

const STEPS = [
  {
    id: "snap",
    title: "Snap & Scam-Shield",
    text: "Photograph the fault. You get the likely causes, a fair price range and the questions to ask, before anyone opens a toolbox.",
    detail: <Diagnosis />,
  },
  {
    id: "escrow",
    title: "Proof-Locked Escrow",
    text: "Your payment is held, not handed over. The technician uploads before and after photos from a link on their phone, and is paid when you approve the work.",
    detail: <EscrowTracker />,
  },
  {
    id: "home-passport",
    title: "Auto-Saved Home Passport",
    text: "The repair, its photos and its 60-day warranty are filed against the appliance. Share the passport with a tenant or buyer by link. Your address stays private.",
    detail: <PassportContents />,
  },
];

export function HowItWorks() {
  return (
    <section id="how-it-works" className="scroll-mt-20 border-t">
      <div className="mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28">
        <Reveal>
          <h2 className="max-w-xl text-[30px] leading-[1.15] text-balance md:text-[40px]">
            How a 30-second repair becomes permanent memory
          </h2>
        </Reveal>
        <ol className="mt-12 md:mt-16">
          {STEPS.map((step, index) => (
            <li key={step.id} id={step.id} className="scroll-mt-20 border-t py-10 md:py-14">
              <Reveal className="grid gap-x-10 gap-y-5 md:grid-cols-[4rem_1fr_1fr] lg:gap-x-16">
                <span className="figure text-sm leading-8 text-muted-foreground">0{index + 1}</span>
                <div>
                  <h3 className="text-[22px] leading-8">{step.title}</h3>
                  <p className="mt-2 max-w-md text-base leading-7 text-muted-foreground">
                    {step.text}
                  </p>
                </div>
                <div className="mt-2 md:mt-0">{step.detail}</div>
              </Reveal>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const panel = "rounded-xl border bg-card p-5 text-sm";

function Diagnosis() {
  const causes = [
    { name: "Dirty filters and coils", share: 50 },
    { name: "Weak run capacitor", share: 30 },
    { name: "Refrigerant leak", share: 20 },
  ];
  return (
    <div className={panel}>
      <p className="font-medium">AC runs, but the room stays warm</p>
      <ul className="mt-4 grid gap-3">
        {causes.map(({ name, share }) => (
          <li key={name}>
            <p className="flex justify-between gap-4">
              {name}
              <span className="figure text-muted-foreground">{share}%</span>
            </p>
            <span className="mt-1.5 block h-1 rounded-full bg-secondary">
              <span
                className="block h-full rounded-full bg-foreground"
                style={{ width: `${share}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-5 flex justify-between gap-4 border-t pt-4">
        Fair price range
        <span className="figure">₹600–₹3,500</span>
      </p>
      <p className="mt-3 leading-6 text-muted-foreground">
        Ask: “Can you show me the gas pressure before you add any gas?”
      </p>
    </div>
  );
}

function EscrowTracker() {
  const stages = [
    { name: "You pay into escrow", note: "₹2,850 held", done: true },
    { name: "Photos lock the proof", note: "Before and after", done: true },
    { name: "You approve, they are paid", note: "Your turn", done: false },
  ];
  return (
    <ol className={panel}>
      {stages.map(({ name, note, done }, index) => {
        const last = index === stages.length - 1;
        return (
          <li key={name} className={cn("relative flex gap-3.5", !last && "pb-6")}>
            {!last && (
              <span aria-hidden className="absolute top-6 bottom-0 left-[11.5px] w-px bg-input" />
            )}
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border",
                done ? "border-foreground bg-foreground text-background" : "border-foreground",
              )}
            >
              {done && <Check aria-label="Done" className="size-3.5" />}
            </span>
            <span className="flex flex-1 flex-wrap justify-between gap-x-4 leading-6">
              <span className="font-medium">{name}</span>
              <span className="text-muted-foreground">{note}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function PassportContents() {
  return (
    <div className={cn(panel, "grid gap-6 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2")}>
      <div>
        <p className="font-medium">Anyone with the link sees</p>
        <ul className="mt-3 grid gap-2">
          {["Rooms and appliances", "Number of proven repairs", "Active warranties"].map((item) => (
            <li key={item} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-forest" />
              {item}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <p className="font-medium">It never shows</p>
        <ul className="mt-3 grid gap-2 text-muted-foreground">
          {["Your name or number", "Your address", "Serial numbers"].map((item) => (
            <li key={item} className="flex gap-2">
              <Minus className="mt-0.5 size-4 shrink-0" />
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
