const LONGEST_SIDE = 2000;

/** Draws a picture smaller, which also drops its location, and saves it as a JPEG. */
export async function toJpeg(
  source: CanvasImageSource,
  width: number,
  height: number,
  code = "",
): Promise<Blob> {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const pen = canvas.getContext("2d")!;
  pen.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (code) {
    const size = Math.round(canvas.width / 18);
    pen.font = `700 ${size}px monospace`;
    pen.fillStyle = "#1c1917";
    pen.fillRect(0, canvas.height - size * 1.5, pen.measureText(code).width + size, size * 1.5);
    pen.fillStyle = "#faf9f6";
    pen.fillText(code, size / 2, canvas.height - size * 0.45);
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("no picture"))),
      "image/jpeg",
      0.85,
    ),
  );
}

/** A 12-megapixel gallery photo becomes small enough for slow 4G. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const picture = await createImageBitmap(file);
  try {
    return await toJpeg(picture, picture.width, picture.height);
  } finally {
    picture.close();
  }
}
