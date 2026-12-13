"use client";

import { Plus, QrCode } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AssetHealthPill, assetName, CATEGORY } from "@/components/asset";
import { EmptyState } from "@/components/page";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { useLanguage, useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { Asset, HomeDetail } from "@/types/api";
import { AddAsset } from "./add-asset";
import { QrTag } from "./qr-tag";

interface RoomsTabProps {
  home: HomeDetail;
  /** The appliance whose QR tag was scanned. */
  highlightedId: string | null;
}

export function RoomsTab({ home, highlightedId }: RoomsTabProps) {
  const t = useText();
  const [adding, setAdding] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [tagged, setTagged] = useState<Asset | null>(null);

  function addTo(room: string | null) {
    setRoomId(room);
    setAdding(true);
  }

  const groups = home.rooms.map(({ id, name }) => ({
    id,
    name,
    assets: home.assets.filter((asset) => asset.room_id === id),
  }));
  const unplaced = home.assets.filter((asset) => asset.room_id === null);

  return (
    <>
      {home.rooms.length === 0 && home.assets.length === 0 ? (
        <EmptyState
          title={t("Start with one appliance", "एक उपकरण से शुरू करें")}
          action={<Button onClick={() => addTo(null)}>{t("Add an appliance", "उपकरण जोड़ें")}</Button>}
        >
          {t(
            "Pick the one that breaks most often. A photo of its sticker fills in the details, and every repair from now on is filed against it.",
            "वह चुनें जो सबसे ज़्यादा ख़राब होता है। स्टिकर की फ़ोटो से जानकारी भर जाएगी, और आगे की हर मरम्मत उसी में दर्ज होगी।",
          )}
        </EmptyState>
      ) : (
        <>
          <div className="mb-8 flex justify-end">
            <Button variant="outline" onClick={() => addTo(null)}>
              <Plus />
              {t("Add appliance", "उपकरण जोड़ें")}
            </Button>
          </div>
          <div className="grid items-start gap-x-5 gap-y-10 md:grid-cols-2 lg:grid-cols-3">
            {groups.map((room) => (
              <RoomSection key={room.id} name={room.name} count={room.assets.length}>
                {room.assets.map((asset) => (
                  <AssetCard
                    key={asset.id}
                    asset={asset}
                    highlighted={asset.id === highlightedId}
                    onShowTag={() => setTagged(asset)}
                  />
                ))}
                {room.assets.length === 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() => addTo(room.id)}
                      className="flex min-h-24 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-input text-sm font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
                    >
                      <Plus className="size-4" />
                      {t("Add an appliance here", "यहाँ उपकरण जोड़ें")}
                    </button>
                  </li>
                )}
              </RoomSection>
            ))}
            {unplaced.length > 0 && (
              <RoomSection name={t("No room chosen", "कमरा नहीं चुना")} count={unplaced.length}>
                {unplaced.map((asset) => (
                  <AssetCard
                    key={asset.id}
                    asset={asset}
                    highlighted={asset.id === highlightedId}
                    onShowTag={() => setTagged(asset)}
                  />
                ))}
              </RoomSection>
            )}
          </div>
        </>
      )}
      <AddAsset home={home} roomId={roomId} open={adding} onOpenChange={setAdding} />
      <QrTag asset={tagged} homeName={home.nickname} onClose={() => setTagged(null)} />
    </>
  );
}

function RoomSection({
  name,
  count,
  children,
}: {
  name: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section className="min-w-0">
      <h2 className="flex items-baseline gap-2.5 text-lg wrap-anywhere">
        {name}
        {count > 0 && (
          <span className="figure text-sm font-normal text-muted-foreground">{count}</span>
        )}
      </h2>
      <ul className="mt-3.5 grid gap-4">{children}</ul>
    </section>
  );
}

interface AssetCardProps {
  asset: Asset;
  highlighted: boolean;
  onShowTag: () => void;
}

function AssetCard({ asset, highlighted, onShowTag }: AssetCardProps) {
  const t = useText();
  const [language] = useLanguage();
  const card = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) card.current?.scrollIntoView({ block: "center" });
  }, [highlighted]);

  const Icon = CATEGORY[asset.category].icon;
  return (
    <li
      ref={card}
      className={cn(
        "flex flex-col rounded-xl border bg-card p-5",
        highlighted && "border-foreground ring-1 ring-foreground",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="flex size-11 items-center justify-center rounded-lg bg-secondary">
          <Icon className="size-[22px]" />
        </span>
        <AssetHealthPill status={asset.health_status} language={language} />
      </div>
      <h3 className="mt-4 text-base wrap-anywhere">{assetName(asset, language)}</h3>
      <p className="figure mt-1 text-[13px] wrap-anywhere text-muted-foreground">
        {asset.model_number ?? t("No model recorded", "मॉडल दर्ज नहीं")}
      </p>
      <div className="mt-auto flex items-center justify-between gap-3 pt-5">
        <p className="text-sm text-muted-foreground">
          {asset.last_serviced_at
            ? t(
                `Serviced ${formatDate(asset.last_serviced_at)}`,
                `सर्विस ${formatDate(asset.last_serviced_at)}`,
              )
            : t("No service recorded", "सर्विस दर्ज नहीं")}
        </p>
        <button
          type="button"
          onClick={onShowTag}
          aria-label={t(`QR tag for ${assetName(asset)}`, `${assetName(asset, "hi")} का QR टैग`)}
          className="-my-2 -mr-2 inline-flex shrink-0 items-center gap-1.5 rounded-md p-2 text-sm font-medium transition-colors hover:bg-secondary"
        >
          <QrCode className="size-4" />
          {t("QR Tag", "QR टैग")}
        </button>
      </div>
    </li>
  );
}
