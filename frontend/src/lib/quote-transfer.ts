/** Sends a photo or clip in pieces, and carries on after a lost connection. */
import { ai, ApiError } from "@/lib/api-client";
import { dropPending, type PendingFile, savePending } from "@/lib/quote-pending";
import type { QuoteFilePurpose, QuoteUploadTicket } from "@/types/api";

const MAX_FAILURES = 5;
const STALLED_AFTER = 30_000;

type OnProgress = (share: number) => void;

/** fetch cannot report progress, so this uses XMLHttpRequest. */
function putPart(url: string, data: Blob, onProgress: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    let watchdog = 0;
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = window.setTimeout(() => request.abort(), STALLED_AFTER);
    };
    const end = (isSent: boolean) => {
      clearTimeout(watchdog);
      if (isSent) resolve();
      else reject(new ApiError(0, "UPLOAD_FAILED", "The file was not sent."));
    };
    request.upload.onprogress = (event) => {
      alive();
      onProgress(event.loaded);
    };
    request.onload = () => end(request.status === 200);
    request.onerror = request.onabort = () => end(false);
    request.open("PUT", url);
    request.send(data);
    alive();
  });
}

/** Waits longer after each failure, and at least until the phone is online again. */
async function waitForNetwork(failures: number) {
  await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** (failures - 1)));
  if (!navigator.onLine) {
    await new Promise((resolve) => window.addEventListener("online", resolve, { once: true }));
  }
}

const getTicket = ({ deviceKey, id }: PendingFile) =>
  ai.get("/media/quote-upload/{device_key}/files/{upload_id}", {
    path: { device_key: deviceKey, upload_id: id },
  });

async function sendParts(item: PendingFile, first: QuoteUploadTicket, onProgress: OnProgress) {
  const { file } = item;
  let ticket = first;
  let failures = 0;
  while (ticket.status === "UPLOADING" && ticket.missing_parts.length > 0) {
    const { part_bytes, missing_parts } = ticket;
    const piece = ({ number }: { number: number }) =>
      file.slice((number - 1) * part_bytes, number * part_bytes);
    const [part, ...rest] = missing_parts;
    const missing = missing_parts.reduce((sum, next) => sum + piece(next).size, 0);
    const sent = file.size - missing;
    try {
      await putPart(part.upload_url, piece(part), (bytes) =>
        onProgress(Math.min(1, (sent + bytes) / file.size)),
      );
      failures = 0;
      ticket = { ...ticket, missing_parts: rest };
    } catch (error) {
      failures += 1;
      if (failures > MAX_FAILURES) throw error;
      await waitForNetwork(failures);
      // Ask again: the piece may have arrived, or its address may be too old.
      try {
        ticket = await getTicket(item);
      } catch (problem) {
        if (problem instanceof ApiError && problem.isClientError) throw problem;
      }
    }
  }
  await ai.post("/media/quote-upload/{device_key}/files/{upload_id}/complete", {
    path: { device_key: item.deviceKey, upload_id: item.id },
  });
  await dropPending(item.id);
}

interface NewFile {
  deviceKey: string;
  purpose: QuoteFilePurpose;
  file: Blob;
  /** The code that was on screen during a live capture. */
  code: string | null;
  onStart: (item: PendingFile) => void;
  onProgress: OnProgress;
}

export async function startSending(options: NewFile) {
  const { deviceKey, purpose, file, code, onStart, onProgress } = options;
  const ticket = await ai.post("/media/quote-upload/{device_key}/files", {
    path: { device_key: deviceKey },
    body: {
      purpose,
      // The recorder adds "; codecs=…". An unknown type is refused by the server.
      content_type: file.type.split(";")[0] as "image/jpeg",
      size_bytes: file.size,
      capture_code: code,
    },
  });
  const item = { id: ticket.id, purpose, file, deviceKey };
  onStart(item);
  await savePending(item);
  await sendParts(item, ticket, onProgress);
}

export async function keepSending(item: PendingFile, onProgress: OnProgress) {
  await sendParts(item, await getTicket(item), onProgress);
}
