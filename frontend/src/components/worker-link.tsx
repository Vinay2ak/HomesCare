"use client";

import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyLink } from "@/lib/share";
import { SITE_URL } from "@/lib/site";

interface WorkerLinkProps {
  title: string;
  token: string;
}

/** The technician's private link. Anyone who has it can add proof to this repair. */
export function WorkerLink({ title, token }: WorkerLinkProps) {
  const url = `${SITE_URL}/w/${token}`;
  const message = `Hi, for "${title}": please add the before and after photos here when you finish. It takes 30 seconds, no app or login.\n${url}`;
  return (
    <div className="grid gap-4">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label="Open the technician's page"
        className="figure block truncate rounded-lg bg-secondary px-3.5 py-3 text-[13px] underline-offset-4 hover:underline"
      >
        {url}
      </a>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Button asChild size="lg">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle />
            Share on WhatsApp
          </a>
        </Button>
        <Button
          variant="outline"
          size="lg"
          onClick={() => void copyLink(url, "Technician's link copied")}
        >
          <Copy />
          Copy link
        </Button>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        Send it only to your technician. It stops working once you approve the repair.
      </p>
    </div>
  );
}
