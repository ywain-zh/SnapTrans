"""Generate a synthetic benchmark image; never captures user screen content."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
root = Path(__file__).resolve().parent.parent
image = Image.new("RGBA", (800, 400), "white")
draw = ImageDraw.Draw(image)
font = ImageFont.truetype("C:/Windows/Fonts/msyh.ttc", 24)
for index, line in enumerate(["Hello OCR 123", "SnapTrans OCR benchmark sample", "中文识别速度与内存测试", "The quick brown fox jumps over the lazy dog.", "Total: 2026.12.20  Price: 123.45"]):
    draw.text((32, 32 + index * 58), line, font=font, fill="black")
target = root / "crates/snaptrans-win/tests/fixtures/ocr.png"
target.parent.mkdir(parents=True, exist_ok=True)
image.save(target)
