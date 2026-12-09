import { useEffect, useRef, useState } from "react";

export interface Photo {
  id: string;
  /** Null for a photo that was uploaded before the page was reloaded. */
  file: File | null;
  /** Empty when there is no file to show. */
  preview: string;
  /** 0 to 1. */
  progress: number;
  /** Set once the photo is in storage. */
  key: string | null;
  error: Error | null;
}

type Upload = (file: File, onProgress: (share: number) => void) => Promise<string>;

/** Photos that upload as soon as they are chosen. Keep it above the step that shows them. */
export function usePhotoUploads(upload: Upload, max: number, uploadedKeys: string[] = []) {
  const [photos, setPhotos] = useState<Photo[]>(() =>
    uploadedKeys.map((key) => ({
      id: key,
      file: null,
      preview: "",
      progress: 1,
      key,
      error: null,
    })),
  );
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, []);

  const change = (id: string, patch: Partial<Photo>) =>
    setPhotos((current) =>
      current.map((photo) => (photo.id === id ? { ...photo, ...patch } : photo)),
    );

  async function send(id: string, file: File) {
    change(id, { error: null, progress: 0 });
    try {
      const key = await upload(file, (progress) => change(id, { progress }));
      change(id, { key, progress: 1 });
    } catch (error) {
      change(id, { error: error instanceof Error ? error : new Error("Upload failed") });
    }
  }

  function add(files: Iterable<File>) {
    const added = [...files].slice(0, max - photos.length).map((file): Photo => {
      const preview = URL.createObjectURL(file);
      previews.current.add(preview);
      return { id: preview, file, preview, progress: 0, key: null, error: null };
    });
    setPhotos((current) => [...current, ...added]);
    for (const { id, file } of added) if (file) void send(id, file);
  }

  function remove(photo: Photo) {
    URL.revokeObjectURL(photo.preview);
    previews.current.delete(photo.preview);
    setPhotos((current) => current.filter(({ id }) => id !== photo.id));
  }

  return {
    photos,
    max,
    add,
    remove,
    retry: (photo: Photo) => photo.file && void send(photo.id, photo.file),
    keys: photos.flatMap(({ key }) => key ?? []),
    isUploading: photos.some(({ key, error }) => !key && !error),
    hasFailed: photos.some(({ error }) => error !== null),
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;
