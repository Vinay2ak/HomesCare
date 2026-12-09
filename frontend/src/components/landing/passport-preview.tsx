import { AirVent, ShieldCheck } from "lucide-react";
import { BeforeAfterSlider } from "@/components/BeforeAfterSlider";
import { HealthRing } from "@/components/health-ring";

/** Sample data in the shape of a real passport. The slider works. */
export function PassportPreview() {
  return (
    <figure aria-label="Sample home passport" className="w-full">
      <div className="rounded-2xl border bg-card">
        <div className="flex items-center justify-between gap-4 p-5 sm:p-6">
          <div>
            <p className="font-heading text-lg font-semibold tracking-[-0.025em]">
              Whitefield Flat
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">Bengaluru</p>
          </div>
          <HealthRing score={92} />
        </div>

        <div className="border-t p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
              <AirVent className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-medium">Daikin 1.5T Split AC</p>
              <p className="mt-0.5 text-sm text-muted-foreground">Master bedroom</p>
            </div>
          </div>
          <BeforeAfterSlider
            before="/sample/ac_before.jpg"
            after="/sample/ac_after.jpg"
            subject="Bedroom AC"
            sizes="(min-width: 1024px) 480px, 90vw"
            className="mt-5 aspect-[16/10]"
            priority
          />
          <p className="mt-3 flex justify-between gap-4 text-sm">
            <span className="text-muted-foreground">Coil cleaned, capacitor replaced</span>
            <span className="figure">₹2,850</span>
          </p>
        </div>

        <div className="flex items-center justify-between gap-4 border-t px-5 py-4 sm:px-6">
          <p className="flex items-center gap-2 text-sm font-medium text-forest">
            <ShieldCheck className="size-5" />
            60-Day Warranty Shield
          </p>
          <p className="text-sm text-muted-foreground">
            <span className="figure text-foreground">47</span> days left
          </p>
        </div>
      </div>
      <figcaption className="mt-3 text-sm text-muted-foreground">
        A sample passport. Drag the picture to compare.
      </figcaption>
    </figure>
  );
}
