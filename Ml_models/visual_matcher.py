import torch
from PIL import Image
from transformers import CLIPProcessor, CLIPModel

_model = None
_processor = None

def get_clip():
    global _model, _processor
    if _model is None:
        model_id = "openai/clip-vit-base-patch32"
        _model = CLIPModel.from_pretrained(model_id)
        _processor = CLIPProcessor.from_pretrained(model_id)
    return _model, _processor

def analyze_ad_image(image_path, vibes=None):
    if vibes is None:
        vibes = [
            "a clean, premium, trustworthy brand advertisement",
            "a trendy Gen-Z streetwear or lifestyle ad",
            "a budget-friendly everyday product deal",
            "a cluttered, cheap, spammy looking ad"
        ]

    model, processor = get_clip()
    image = Image.open(image_path).convert("RGB")

    # Deep Learning compares the image pixels against every text vibe
    inputs = processor(text=vibes, images=image, return_tensors="pt", padding=True)
    with torch.no_grad():
        outputs = model(**inputs)

    # Convert raw math scores into clean percentages
    probs = outputs.logits_per_image.softmax(dim=1)[0]

    results = []
    for vibe, score in zip(vibes, probs):
        results.append({
            "vibe": vibe,
            "match_percent": round(float(score) * 100, 1)
        })

    results.sort(key=lambda x: x["match_percent"], reverse=True)
    return results
