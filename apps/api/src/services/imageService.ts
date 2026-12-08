import sharp from "sharp";

export interface ProcessedImages {
  cleanBuffer: Buffer;
  thumbBuffer: Buffer;
}

/**
 * Strips all EXIF/GPS metadata and produces a clean JPEG plus a 400px thumbnail.
 */
export async function stripExifAndMakeThumbnail(inputBuffer: Buffer): Promise<ProcessedImages> {
  const cleanBuffer = await sharp(inputBuffer)
    .rotate()
    .jpeg({ quality: 88 })
    .toBuffer();

  const thumbBuffer = await sharp(inputBuffer)
    .rotate()
    .resize(400, 400, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 80 })
    .toBuffer();

  return { cleanBuffer, thumbBuffer };
}
