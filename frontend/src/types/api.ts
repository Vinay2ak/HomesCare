/**
 * Short names for the backend's schemas.
 *
 * They point at the generated files, which are kept in the repository, so they
 * match the backend exactly and work while it is offline. After an API change,
 * run `bash scripts/export_openapi.sh` in backend/, then `npm run gen:types`.
 */
import type { components as Ai } from "./generated/ai";
import type { components as Core } from "./generated/core";
import type { components as Escrow } from "./generated/escrow";

type CoreSchemas = Core["schemas"];
type EscrowSchemas = Escrow["schemas"];
type AiSchemas = Ai["schemas"];

export type ErrorBody = CoreSchemas["ErrorResponse"];

export type User = CoreSchemas["UserOut"];
export type TokenResponse = CoreSchemas["TokenOut"];
export type TwoStepTicket = CoreSchemas["TwoStepOut"];
export type Worker = CoreSchemas["WorkerOut"];

export type Home = CoreSchemas["HomeOut"];
export type HomeDetail = CoreSchemas["HomeDetail"];
export type HomeSummary = CoreSchemas["HomeSummary"];
export type Room = CoreSchemas["RoomOut"];
export type Asset = CoreSchemas["AssetOut"];
export type AssetCategory = CoreSchemas["AssetCategory"];
export type AssetHealth = CoreSchemas["AssetHealth"];
export type TimelineEntry = CoreSchemas["TimelineEntry"];
export type Passport = CoreSchemas["PassportOut"];
export type PassportAsset = CoreSchemas["PassportAsset"];
export type PassportWarranty = CoreSchemas["PassportWarranty"];

export type Job = CoreSchemas["JobOut"];
export type JobDetail = CoreSchemas["JobDetail"];
export type JobSource = CoreSchemas["JobSource"];
export type JobStatus = CoreSchemas["JobStatus"];
export type JobProof = CoreSchemas["ProofOut"];
export type WorkerJobCard = CoreSchemas["WorkerJobCard"];
export type Warranty = CoreSchemas["WarrantyOut"];
export type HomeWarranty = CoreSchemas["HomeWarrantyOut"];

export type AcType = CoreSchemas["AcType"];
export type QuoteAppliance = CoreSchemas["QuoteAppliance"];
export type QuoteCheck = CoreSchemas["QuoteCheckOut"];
export type QuoteCheckDetail = CoreSchemas["QuoteCheckDetail"];
export type QuoteFile = CoreSchemas["QuoteFileOut"];
export type QuoteItem = CoreSchemas["QuoteItem"];
export type QuoteLineInput = CoreSchemas["QuoteLineIn"];
export type QuoteStatus = CoreSchemas["QuoteStatus"];
export type QuoteLine = CoreSchemas["QuoteLineOut"];
export type QuoteDecision = CoreSchemas["QuoteDecision"]["decision"];
export type GuestQuote = CoreSchemas["GuestQuote"];
export type Verdict = CoreSchemas["Verdict"];
export type Review = CoreSchemas["ReviewOut"];
export type ReviewDetail = CoreSchemas["ReviewDetail"];
export type ReviewFlag = CoreSchemas["ReviewFlag"];
export type PriceRange = CoreSchemas["PriceRangeOut"];
export type PriceBook = CoreSchemas["PriceBook"];
export type PricePoint = CoreSchemas["PricePointOut"];
export type PricePointInput = CoreSchemas["PricePointIn"];
export type PriceStatus = CoreSchemas["PriceStatus"];
export type PriceImportReport = CoreSchemas["PriceImportReport"];
export type Prices = CoreSchemas["Prices"];
export type HomePlan = CoreSchemas["PlanOut"];
export type Payment = CoreSchemas["PaymentOut"];
export type PaymentKind = CoreSchemas["PaymentKind"];
export type Metrics = CoreSchemas["Metrics"];
export type JudgementInput = Omit<CoreSchemas["JudgedLine"], "line_id">;
export type VerdictInput = CoreSchemas["VerdictIn"];

export type EscrowAccount = EscrowSchemas["EscrowOut"];
export type EscrowDetail = EscrowSchemas["EscrowDetail"];
export type EscrowStatus = EscrowSchemas["EscrowStatus"];
export type LedgerEntry = EscrowSchemas["LedgerEntryOut"];
export type Dispute = EscrowSchemas["DisputeOut"];

export type Diagnosis = AiSchemas["DiagnosisOut"];
export type Invoice = AiSchemas["InvoiceOut"];
export type AssetLabel = AiSchemas["AssetLabelOut"];
export type Notification = AiSchemas["NotificationOut"];
export type QuoteFilePurpose = AiSchemas["QuoteFilePurpose"];
export type QuoteUpload = AiSchemas["QuoteUploadOut"];
export type QuoteUploadTicket = AiSchemas["QuoteUploadTicket"];
export type UploadTicket = AiSchemas["PresignUploadOut"];
export type UploadPurpose = AiSchemas["MediaPurpose"];
export type WorkerUploadPurpose = AiSchemas["WorkerPresignUpload"]["purpose"];
