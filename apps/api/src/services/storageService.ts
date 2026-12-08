import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

let s3Client: S3Client | null = null;

function getS3(): S3Client {
  if (!process.env.S3_ENDPOINT || !process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    throw new Error("S3/R2 storage environment variables are not configured");
  }
  if (!s3Client) {
    s3Client = new S3Client({
      region: process.env.S3_REGION || "auto",
      endpoint: process.env.S3_ENDPOINT,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return s3Client;
}

function getBucket(): string {
  return process.env.S3_BUCKET || "photosearch";
}

export async function createSignedUploadUrl(objectKey: string, contentType: string): Promise<string> {
  const command = new PutObjectCommand({
    Bucket: getBucket(),
    Key: objectKey,
    ContentType: contentType,
  });
  return getSignedUrl(getS3(), command, { expiresIn: 300 });
}

export async function createSignedReadUrl(objectKey: string): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getBucket(),
    Key: objectKey,
  });
  return getSignedUrl(getS3(), command, { expiresIn: 900 });
}

export async function downloadObjectBuffer(objectKey: string): Promise<Buffer> {
  const res = await getS3().send(new GetObjectCommand({ Bucket: getBucket(), Key: objectKey }));
  if (!res.Body) throw new Error(`Empty object body for ${objectKey}`);
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}

export async function uploadObjectBuffer(
  objectKey: string,
  body: Buffer,
  contentType: string
): Promise<void> {
  await getS3().send(
    new PutObjectCommand({
      Bucket: getBucket(),
      Key: objectKey,
      Body: body,
      ContentType: contentType,
    })
  );
}
