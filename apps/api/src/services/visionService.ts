import { z } from "zod";

export const VisionCaptionSchema = z.object({
  caption: z.string().trim().min(1),
  tags: z.array(z.string().trim().min(1)).max(15).default([]),
});

export type VisionCaptionResult = z.infer<typeof VisionCaptionSchema>;

export async function generatePhotoCaption(imageBuffer: Buffer): Promise<VisionCaptionResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required for photo captioning");
  }

  const base64 = imageBuffer.toString("base64");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          role: "user",
          parts: [
            {
              text: 'Describe this photo concisely in 1-2 sentences and list 3-8 searchable tags. Return ONLY valid JSON: {"caption": string, "tags": string[]}.',
            },
            {
              inlineData: {
                mimeType: "image/jpeg",
                data: base64,
              },
            },
          ],
        },
      ],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
      },
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Gemini Vision API error (${response.status}): ${errText}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  return VisionCaptionSchema.parse(JSON.parse(cleaned));
}
