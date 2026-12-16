# Draws the plain placeholder mark (navy field, amber edge, cream W) as PNG icons.
# Usage: python3 make_icons.py OUTPUT_DIR
import sys
from PIL import Image, ImageDraw

NAVY, AMBER, CREAM = (0x16, 0x39, 0x73), (0xF0, 0x9A, 0x1F), (0xF5, 0xE8, 0xD8)

def icon(size):
    s = 4  # draw big, shrink for smooth edges
    n = size * s
    img = Image.new('RGB', (n, n), NAVY)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, n * 40 // 512, n], fill=AMBER)
    pts = [(136, 176), (196, 336), (256, 216), (316, 336), (376, 176)]
    pts = [(x * n // 512, y * n // 512) for x, y in pts]
    w = n * 44 // 512
    d.line(pts, fill=CREAM, width=w, joint='curve')
    r = w // 2
    for x, y in pts:
        d.ellipse([x - r, y - r, x + r, y + r], fill=CREAM)
    return img.resize((size, size), Image.LANCZOS)

out = sys.argv[1]
for name, size in (('icon-192.png', 192), ('icon-512.png', 512), ('apple-touch-icon.png', 180)):
    icon(size).save(f'{out}/{name}')
    print(name, size)
