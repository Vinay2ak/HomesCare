import { BadgeCheck, ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AssetHealthLabel, assetName, CATEGORY } from "@/components/asset";
import { Brand, BrandMark } from "@/components/brand";
import { HealthRing } from "@/components/health-ring";
import { formatDate } from "@/lib/format";
import { getPassport, passportId, type PassportRecord } from "@/lib/passport";
import type { Passport, PassportAsset } from "@/types/api";

type Props = PageProps<"/passport/[slug]">;

const count = (amount: number, one: string, many = `${one}s`) =>
  `${amount} ${amount === 1 ? one : many}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  // Only people who are given the link should find the page.
  const robots = { index: false, follow: false };
  const record = await getPassport(slug).catch(() => null);
  if (!record) return { title: "Home Passport", robots };

  const { passport, warranties } = record;
  const title = `${passport.nickname}, ${passport.city}: Home Passport`;
  const description = [
    `Home health ${passport.home_health_score}/100`,
    count(passport.verified_repair_count, "verified repair"),
    count(warranties.length, "active warranty", "active warranties"),
    count(passport.assets.length, "appliance"),
  ].join(" · ");
  return {
    title,
    description,
    robots,
    openGraph: {
      type: "website",
      siteName: "HomeCare OS",
      locale: "en_IN",
      url: `/passport/${slug}`,
      title,
      description,
    },
    twitter: { card: "summary", title, description },
  };
}

export default async function PassportPage({ params }: Props) {
  const { slug } = await params;
  const record = await getPassport(slug);
  if (!record) notFound();
  const { passport, warranties } = record;

  return (
    <div className="mx-auto max-w-3xl px-5 pb-16 md:px-8">
      <header className="flex h-16 items-center justify-between gap-4">
        <Link href="/" aria-label="HomeCare OS" className="rounded-md">
          <Brand />
        </Link>
        <span className="text-sm text-muted-foreground">Home Passport</span>
      </header>

      <main>
        <section className="mt-4 rounded-2xl border bg-card">
          <div className="flex flex-col items-center gap-7 p-6 text-center sm:flex-row sm:justify-between sm:p-9 sm:text-left">
            <div className="min-w-0">
              {passport.verified_repair_count > 0 && (
                <p className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-forest">
                  <BadgeCheck className="size-5" />
                  Verified Home
                </p>
              )}
              <h1 className="text-[30px] leading-9 text-balance wrap-anywhere sm:text-4xl sm:leading-11">
                {passport.nickname}
              </h1>
              <p className="mt-2 text-muted-foreground">{passport.city}</p>
            </div>
            <div className="flex flex-col items-center gap-3">
              <HealthRing score={passport.home_health_score} size="lg" tone="forest" />
              <p className="text-sm font-medium">Home Health Score</p>
            </div>
          </div>
          <dl className="grid grid-cols-3 divide-x border-t text-center">
            <Total value={passport.verified_repair_count} one="Verified repair" />
            <Total value={warranties.length} one="Active warranty" many="Active warranties" />
            <Total value={passport.assets.length} one="Appliance" />
          </dl>
        </section>

        {warranties.length > 0 && <Warranties warranties={warranties} />}
        <Rooms passport={passport} />
      </main>

      <Stamp slug={slug} record={record} />
    </div>
  );
}

function Total({ value, one, many = `${one}s` }: { value: number; one: string; many?: string }) {
  return (
    <div className="flex flex-col-reverse justify-end px-2 py-5">
      <dt className="mt-1 text-xs leading-4 text-muted-foreground sm:text-sm">
        {value === 1 ? one : many}
      </dt>
      <dd className="figure text-2xl font-medium">{value}</dd>
    </div>
  );
}

function Warranties({ warranties }: { warranties: PassportRecord["warranties"] }) {
  return (
    <section className="mt-12">
      <h2 className="text-xl">Active warranties</h2>
      <ul className="mt-4 divide-y rounded-xl border bg-card">
        {warranties.map((warranty) => (
          <li key={warranty.certificate_code} className="flex items-start gap-3.5 p-5">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-forest" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-medium wrap-anywhere">{warranty.job_title}</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Covered until {formatDate(warranty.expires_at)}
              </p>
              <p className="figure mt-1 text-[13px] text-muted-foreground">
                {warranty.certificate_code}
              </p>
            </div>
            <p className="shrink-0 text-right text-sm text-muted-foreground">
              <span className="figure block text-xl leading-6 font-medium text-foreground">
                {warranty.daysLeft}
              </span>
              {warranty.daysLeft === 1 ? "day left" : "days left"}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Rooms({ passport }: { passport: Passport }) {
  // Rooms can share a name, and assets refer to rooms by name.
  const byRoom = new Map<string, PassportAsset[]>(passport.rooms.map((room) => [room.name, []]));
  const unplaced: PassportAsset[] = [];
  for (const asset of passport.assets) {
    (byRoom.get(asset.room_name ?? "") ?? unplaced).push(asset);
  }
  const groups = [...byRoom];
  if (unplaced.length > 0) groups.push([byRoom.size > 0 ? "Elsewhere" : "Appliances", unplaced]);

  return (
    <section className="mt-12">
      <h2 className="text-xl">Rooms and appliances</h2>
      {groups.length === 0 ? (
        <p className="mt-3 text-muted-foreground">The owner has not added any yet.</p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {groups.map(([room, assets]) => (
            <section key={room} className="rounded-xl border bg-card p-5">
              <h3 className="text-base wrap-anywhere">{room}</h3>
              {assets.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No appliances recorded</p>
              ) : (
                <ul className="mt-4 grid gap-5">
                  {assets.map((asset, index) => (
                    <AssetItem key={index} asset={asset} />
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

function AssetItem({ asset }: { asset: PassportAsset }) {
  const { icon: Icon } = CATEGORY[asset.category];
  return (
    <li className="flex gap-3.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-secondary">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p className="text-[15px] font-medium wrap-anywhere">{assetName(asset)}</p>
        <p className="mt-1">
          <AssetHealthLabel status={asset.health_status} />
        </p>
        {asset.model_number && (
          <p className="mt-0.5 wrap-anywhere text-muted-foreground">{asset.model_number}</p>
        )}
        {asset.last_serviced_at && (
          <p className="mt-0.5 text-muted-foreground">
            Serviced {formatDate(asset.last_serviced_at)}
          </p>
        )}
        {asset.warranty_expiry && (
          <p className="mt-0.5 text-muted-foreground">
            Maker&apos;s warranty to {formatDate(asset.warranty_expiry)}
          </p>
        )}
      </div>
    </li>
  );
}

function Stamp({ slug, record }: { slug: string; record: PassportRecord }) {
  return (
    <footer className="mt-12 rounded-xl border border-dashed border-input p-5 sm:p-6">
      <p className="flex items-center gap-2 text-[15px] font-medium">
        <BrandMark className="size-5" />
        Verified by HomeCare OS
      </p>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
        Repairs and their warranties count only after photo proof and approval by the owner.
        Appliance details are entered by the owner.
      </p>
      <dl className="mt-5 grid gap-x-8 gap-y-4 border-t border-dashed border-input pt-5 text-sm sm:grid-cols-3">
        <StampField label="Passport ID">{passportId(slug)}</StampField>
        <StampField label="Record fingerprint">{record.fingerprint}</StampField>
        <StampField label="Read on">{formatDate(record.readAt)}</StampField>
      </dl>
    </footer>
  );
}

function StampField({ label, children }: { label: string; children: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="figure mt-1 text-[13px]">{children}</dd>
    </div>
  );
}
