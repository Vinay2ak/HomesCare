"use client";

import { Printer } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useRef } from "react";
import { assetName } from "@/components/asset";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site";
import { useLanguage, useText } from "@/lib/use-language";
import type { Asset } from "@/types/api";

interface QrTagProps {
  asset: Asset | null;
  homeName: string;
  onClose: () => void;
}

export function QrTag({ asset, homeName, onClose }: QrTagProps) {
  const t = useText();
  return (
    <Modal
      open={asset !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("QR tag", "QR टैग")}
      description={t(
        "Stick it on the appliance. Scanning it opens this record for you. Nobody else can see it.",
        "इसे उपकरण पर चिपकाएँ। स्कैन करने पर आपके लिए यह रिकॉर्ड खुलेगा। कोई और इसे नहीं देख सकता।",
      )}
    >
      {asset && <Tag asset={asset} homeName={homeName} />}
    </Modal>
  );
}

function Tag({ asset, homeName }: { asset: Asset; homeName: string }) {
  const t = useText();
  const [language] = useLanguage();
  const code = useRef<SVGSVGElement>(null);
  return (
    <>
      <div className="flex items-center gap-5 rounded-xl border p-5">
        <QRCodeSVG
          ref={code}
          value={`${SITE_URL}/assets/qr/${asset.qr_code_token}`}
          size={132}
          level="M"
          marginSize={0}
          fgColor="#1C1917"
          title={t(`QR code for ${assetName(asset)}`, `${assetName(asset, "hi")} का QR कोड`)}
          className="shrink-0"
        />
        <div className="min-w-0">
          <p className="font-medium wrap-anywhere">{assetName(asset, language)}</p>
          {asset.model_number && (
            <p className="figure mt-1 text-[13px] wrap-anywhere text-muted-foreground">
              {asset.model_number}
            </p>
          )}
          <p className="mt-1 text-sm text-muted-foreground">{homeName}</p>
        </div>
      </div>
      <Button
        size="lg"
        className="mt-5 w-full"
        onClick={() =>
          code.current &&
          printTag(code.current, [
            assetName(asset, language),
            asset.model_number,
            homeName,
            "HomeCare OS",
          ])
        }
      >
        <Printer />
        {t("Print tag", "टैग प्रिंट करें")}
      </Button>
    </>
  );
}

/** Prints only the tag, from a hidden frame, so that no page styles are involved. */
function printTag(code: SVGSVGElement, lines: (string | null)[]) {
  const frame = document.createElement("iframe");
  frame.title = "QR tag";
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;visibility:hidden";
  document.body.append(frame);
  const page = frame.contentDocument;
  const view = frame.contentWindow;
  if (!page || !view) return;

  const style = page.createElement("style");
  style.textContent = `
    @page { margin: 12mm }
    body { margin: 0; font: 10pt/1.4 Arial, sans-serif; color: #1c1917 }
    main { display: flex; align-items: center; gap: 5mm; width: 85mm; padding: 4mm;
           border: 0.3mm solid #1c1917; border-radius: 3mm; box-sizing: border-box }
    svg { width: 30mm; height: 30mm; flex: none }
    p { margin: 0; overflow-wrap: anywhere } p:first-child { font-weight: 700 }`;
  page.head.append(style);
  const tag = page.createElement("main");
  const text = page.createElement("div");
  for (const line of lines) {
    if (!line) continue;
    const paragraph = page.createElement("p");
    paragraph.textContent = line;
    text.append(paragraph);
  }
  tag.append(page.importNode(code, true), text);
  page.body.append(tag);

  view.addEventListener("afterprint", () => frame.remove());
  view.print();
}
