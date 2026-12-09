import { ai, ApiError } from "@/lib/api-client";
import type { UploadPurpose, UploadTicket, WorkerUploadPurpose } from "@/types/api";

export const PHOTO_TYPES = "image/jpeg,image/png,image/webp";

/** Called with the part sent so far, from 0 to 1. */
type OnProgress = (share: number) => void;
type PresignBody = { content_type: "image/jpeg"; size_bytes: number };

const unreadable = () =>
  new ApiError(0, "PHOTO_UNREADABLE", "That photo can't be read. Use a JPEG, PNG or WebP image.");

async function upload(
  file: File,
  presign: (body: PresignBody) => Promise<UploadTicket>,
  onProgress?: OnProgress,
): Promise<string> {
  if (!PHOTO_TYPES.split(",").includes(file.type)) throw unreadable();
  // Loaded on first use: most visits upload nothing.
  const { default: compress } = await import("browser-image-compression");
  const photo = await compress(file, {
    maxWidthOrHeight: 1600,
    maxSizeMB: 1,
    fileType: "image/jpeg",
    // Its worker would load code from a public CDN.
    useWebWorker: false,
  }).catch(() => {
    throw unreadable();
  });
  const ticket = await presign({ content_type: "image/jpeg", size_bytes: photo.size });
  await put(ticket.upload_url, photo, onProgress);
  return ticket.object_key;
}

/** XMLHttpRequest, because fetch does not report how much has been sent. */
function put(url: string, photo: Blob, onProgress?: OnProgress): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = () =>
      reject(
        new ApiError(
          request.status,
          "UPLOAD_FAILED",
          "The photo didn't upload. Check your connection and try again.",
        ),
      );
    request.upload.onprogress = ({ loaded, total }) => onProgress?.(total ? loaded / total : 0);
    request.onload = () => (request.status === 200 ? resolve() : fail());
    request.onerror = fail;
    request.ontimeout = fail;
    request.timeout = 120_000;
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", "image/jpeg");
    request.send(photo);
  });
}

/** Shrink a photo, upload it to storage, and return its key. */
export const uploadPhoto = (file: File, purpose: UploadPurpose, onProgress?: OnProgress) =>
  upload(
    file,
    (body) => ai.post("/media/presign-upload", { body: { ...body, purpose } }),
    onProgress,
  );

/** The same for a technician, whose link takes the place of a login. */
export const uploadWorkerPhoto = (
  worker_magic_token: string,
  file: File,
  purpose: WorkerUploadPurpose,
  onProgress?: OnProgress,
) =>
  upload(
    file,
    (body) =>
      ai.post("/media/worker-link/{worker_magic_token}/presign-upload", {
        path: { worker_magic_token },
        body: { ...body, purpose },
      }),
    onProgress,
  );
