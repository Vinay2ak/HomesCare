import { Check } from "lucide-react";
import Image from "next/image";

const STATS = [
  { value: "Escrow", label: "held until you approve" },
  { value: "60 days", label: "warranty on released repairs" },
];

const HOLLOW = "fill-card stroke-muted-foreground/60";
const BRANCH = "fill-card stroke-forest";

/** One repair, drawn as a branch that leaves everyday life and rejoins it fixed. */
function RepairLine() {
  return (
    <svg viewBox="0 -14 930 164" className="h-[12vh] max-h-40 w-full shrink-0" aria-hidden>
      <path d="M0 105H930" fill="none" strokeWidth={2} className="stroke-input" />
      <path
        d="M200 105C275 105 285 25 360 25H600C675 25 685 105 758 105"
        fill="none"
        strokeWidth={2}
        className="stroke-forest"
      />
      <g strokeWidth={2.5}>
        {[80, 200, 440, 878].map((x) => (
          <circle key={x} cx={x} cy={105} r={10} className={HOLLOW} />
        ))}
        {[360, 480, 600].map((x) => (
          <circle key={x} cx={x} cy={25} r={9} className={BRANCH} />
        ))}
      </g>
      <circle cx={758} cy={105} r={15} className="fill-forest" />
      <path d="m751 105 5 5 9-10" fill="none" strokeWidth={2.5} className="stroke-white" />
      <g className="fill-muted-foreground font-mono text-[15px]">
        <text x={387} y={7}>
          repair/leaking-tap
        </text>
        <text x={80} y={140}>
          home
        </text>
        <text x={782} y={140}>
          protected
        </text>
      </g>
    </svg>
  );
}

export function LoginShowcase() {
  return (
    <aside
      aria-label="About HomeCare OS"
      className="hidden min-h-0 flex-col justify-between gap-4 overflow-hidden rounded-2xl border bg-secondary py-7 xl:py-8 lg:flex"
    >
      <div className="flex items-start justify-between gap-6 px-12">
        <p className="hidden max-w-[30ch] text-lg xl:block leading-7 text-muted-foreground">
          Repairs, warranties, proof photos and payments for your home, in one place.
        </p>
        <figure className="relative h-[18vh] max-h-56 min-h-32 w-full shrink-0 overflow-hidden rounded-2xl border border-border xl:w-[22rem]">
          <Image
            src="/homes/house.jpg"
            alt="A modern house with warm lights at dusk"
            fill
            sizes="360px"
            loading="eager"
            className="object-cover"
          />
          <figcaption className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-[13px] font-medium text-forest">
            <Check className="size-3.5" />
            protected
          </figcaption>
        </figure>
      </div>

      <RepairLine />

      <div className="grid min-h-20 flex-1 grid-cols-2 gap-3 px-12 [@media(max-height:679px)]:hidden">
        {[
          { src: "/homes/living.jpg", alt: "A bright living room full of plants" },
          { src: "/homes/kitchen.jpg", alt: "A clean white kitchen" },
        ].map((photo) => (
          <div key={photo.src} className="relative overflow-hidden rounded-2xl">
            <Image
              {...photo}
              alt={photo.alt}
              fill
              sizes="30vw"
              loading="eager"
              className="object-cover"
            />
          </div>
        ))}
      </div>

      <div className="px-12">
        <p className="font-heading text-[clamp(2.5rem,min(4.4vw,8vh),5rem)] leading-[1.05] font-semibold tracking-[-0.025em]">
          Every home
          <br />
          has a story.
        </p>
        <p className="mt-4 max-w-[46ch] text-[15px] leading-6 text-muted-foreground">
          Keep yours safe: every fix proved with photos, every rupee released only when you say so.
        </p>
        <dl className="mt-6 flex gap-14">
          {STATS.map(({ value, label }) => (
            <div key={value}>
              <dt className="font-heading text-xl font-semibold tracking-[-0.025em]">{value}</dt>
              <dd className="text-[15px] text-muted-foreground">{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </aside>
  );
}
