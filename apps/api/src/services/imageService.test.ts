import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { stripExifAndMakeThumbnail } from "./imageService.js";

describe("stripExifAndMakeThumbnail", () => {
  it("strips camera and GPS EXIF metadata and creates a resized thumbnail", async () => {
    const withExif = await sharp({
      create: {
        width: 800,
        height: 600,
        channels: 3,
        background: { r: 20, g: 120, b: 200 },
      },
    })
      .withMetadata({
        exif: {
          IFD0: { Make: "Canon", Model: "EOS R5" },
          GPS: {
            GPSLatitudeRef: "N",
            GPSLatitude: "37/1 46/1 30/1",
            GPSLongitudeRef: "W",
            GPSLongitude: "122/1 25/1 10/1",
          },
        },
      })
      .jpeg()
      .toBuffer();

    const beforeMeta = await sharp(withExif).metadata();
    expect(beforeMeta.exif).toBeDefined();

    const { cleanBuffer, thumbBuffer } = await stripExifAndMakeThumbnail(withExif);

    const cleanMeta = await sharp(cleanBuffer).metadata();
    const thumbMeta = await sharp(thumbBuffer).metadata();

    expect(cleanMeta.exif).toBeUndefined();
    expect(thumbMeta.exif).toBeUndefined();
    expect(thumbMeta.width).toBeLessThanOrEqual(400);
  });
});
