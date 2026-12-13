"use client";

import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from "framer-motion";
import { ChevronsLeftRight } from "lucide-react";
import Image from "next/image";
import { type PointerEvent, useRef, useState } from "react";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";

interface BeforeAfterSliderProps {
  before: string;
  after: string;
  /** What both pictures show, for example "Bedroom AC". */
  subject: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  unoptimized?: boolean;
}

/** Movement, in pixels, that tells a sideways drag from a tap or a scroll. */
const DRAG_START = 4;

/**
 * Two pictures of the same view with a divider to drag. The divider follows the
 * pointer without re-rendering. A range input underneath serves keyboards and
 * screen readers, and a vertical swipe still scrolls the page.
 */
export function BeforeAfterSlider({
  before,
  after,
  subject,
  sizes,
  className,
  priority,
  unoptimized,
}: BeforeAfterSliderProps) {
  const t = useText();
  const position = useMotionValue(50);
  const [percent, setPercent] = useState(50);
  const [isDragging, setIsDragging] = useState(false);
  const press = useRef<{ x: number; isDrag: boolean } | null>(null);
  const reducedMotion = useReducedMotion();

  const hidden = useTransform(position, (value) => 100 - value);
  const clipPath = useMotionTemplate`inset(0 ${hidden}% 0 0)`;
  const left = useMotionTemplate`${position}%`;
  const beforeOpacity = useTransform(position, [14, 24], [0, 1]);
  const afterOpacity = useTransform(position, [76, 86], [1, 0]);
  useMotionValueEvent(position, "change", (value) => setPercent(Math.round(value)));

  function positionOf(event: PointerEvent<HTMLElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return Math.min(100, Math.max(0, ((event.clientX - box.left) / box.width) * 100));
  }

  function glideTo(value: number) {
    if (reducedMotion) position.set(value);
    else animate(position, value, { duration: 0.25, ease: [0.22, 1, 0.36, 1] });
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    press.current = { x: event.clientX, isDrag: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!press.current || !event.isPrimary) return;
    if (!press.current.isDrag) {
      if (Math.abs(event.clientX - press.current.x) < DRAG_START) return;
      press.current.isDrag = true;
      setIsDragging(true);
    }
    position.stop();
    position.set(positionOf(event));
  }

  function up(event: PointerEvent<HTMLDivElement>) {
    if (press.current && !press.current.isDrag) glideTo(positionOf(event));
    end();
  }

  /** Also when the browser takes the touch over to scroll. */
  function end() {
    press.current = null;
    setIsDragging(false);
  }

  const picture = { fill: true, sizes, draggable: false, priority, unoptimized } as const;
  return (
    <div
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={end}
      className={cn(
        "relative isolate cursor-ew-resize touch-pan-y overflow-hidden rounded-lg bg-secondary select-none has-focus-visible:ring-2 has-focus-visible:ring-foreground has-focus-visible:ring-offset-2",
        className,
      )}
    >
      <Image
        {...picture}
        src={after}
        alt={t(`${subject}, after the repair`, `${subject}, मरम्मत के बाद`)}
        className="object-cover"
      />
      <motion.div className="absolute inset-0" style={{ clipPath }}>
        <Image
          {...picture}
          src={before}
          alt={t(`${subject}, before the repair`, `${subject}, मरम्मत से पहले`)}
          className="object-cover"
        />
      </motion.div>
      <motion.span aria-hidden style={{ opacity: beforeOpacity }} className={cn(pill, "left-3")}>
        {t("Before", "पहले")}
      </motion.span>
      <motion.span aria-hidden style={{ opacity: afterOpacity }} className={cn(pill, "right-3")}>
        {t("After", "बाद में")}
      </motion.span>
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-background"
        style={{ left }}
      >
        <span
          className={cn(
            "absolute top-1/2 left-1/2 flex size-11 -translate-1/2 items-center justify-center rounded-full border bg-background transition-[scale] duration-200",
            isDragging && "scale-90",
          )}
        >
          <ChevronsLeftRight className="size-5" />
        </span>
      </motion.div>
      <input
        type="range"
        min={0}
        max={100}
        step={1}
        value={percent}
        onChange={(event) => {
          position.stop();
          position.set(Number(event.target.value));
        }}
        aria-label={t(`Compare ${subject} before and after`, `${subject}: पहले और बाद की तुलना`)}
        aria-valuetext={t(
          `${percent}% before, ${100 - percent}% after`,
          `${percent}% पहले, ${100 - percent}% बाद`,
        )}
        className="pointer-events-none absolute inset-0 size-full opacity-0"
      />
    </div>
  );
}

const pill =
  "absolute top-3 rounded-full bg-background px-2.5 py-1 text-[11px] leading-4 font-medium tracking-[0.06em] uppercase";
