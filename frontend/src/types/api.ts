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

export type EscrowAccount = EscrowSchemas["EscrowOut"];
export type EscrowDetail = EscrowSchemas["EscrowDetail"];
export type EscrowStatus = EscrowSchemas["EscrowStatus"];
export type LedgerEntry = EscrowSchemas["LedgerEntryOut"];
export type Dispute = EscrowSchemas["DisputeOut"];

export type Diagnosis = AiSchemas["DiagnosisOut"];
export type Invoice = AiSchemas["InvoiceOut"];
export type AssetLabel = AiSchemas["AssetLabelOut"];
export type Notification = AiSchemas["NotificationOut"];
export type UploadTicket = AiSchemas["PresignUploadOut"];
export type UploadPurpose = AiSchemas["MediaPurpose"];
export type WorkerUploadPurpose = AiSchemas["WorkerPresignUpload"]["purpose"];
