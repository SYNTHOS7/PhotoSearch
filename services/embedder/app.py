import base64
import io
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from PIL import Image
import torch
from transformers import CLIPModel, CLIPProcessor

MODEL_ID = "openai/clip-vit-base-patch32"

app = FastAPI(title="PhotoSearch CLIP Embedder", version="0.1.0")

model = CLIPModel.from_pretrained(MODEL_ID)
processor = CLIPProcessor.from_pretrained(MODEL_ID)
model.eval()


class EmbedTextRequest(BaseModel):
    text: str


class EmbedImageRequest(BaseModel):
    image_base64: str


def normalize(vec: torch.Tensor) -> list[float]:
    norm = vec / vec.norm(p=2, dim=-1, keepdim=True)
    return norm.squeeze(0).tolist()


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_ID, "dim": 512}


@app.post("/embed-text")
def embed_text(req: EmbedTextRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Text cannot be empty")
    inputs = processor(text=[req.text], return_tensors="pt", padding=True, truncation=True)
    with torch.no_grad():
        features = model.get_text_features(**inputs)
    return {"embedding": normalize(features), "model_version": MODEL_ID}


@app.post("/embed-image")
def embed_image(req: EmbedImageRequest):
    try:
        raw = base64.b64decode(req.image_base64)
        image = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image: {exc}") from exc

    inputs = processor(images=image, return_tensors="pt")
    with torch.no_grad():
        features = model.get_image_features(**inputs)
    return {"embedding": normalize(features), "model_version": MODEL_ID}
