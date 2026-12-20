#!/usr/bin/env python3
"""Convert a solid-backdrop Nano Banana avatar image into a 256x256 RGBA cutout PNG.

Usage:
    python3 .agents/skills/razzmatazz-avatars/scripts/process_avatar.py <input> <output.png>
"""

from collections import deque
import math
import sys
from pathlib import Path
from PIL import Image


def rgb_dist(c1: tuple[int, int, int], c2: tuple[float, float, float]) -> float:
    return math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2)


def sample_corner_color(img: Image.Image) -> tuple[float, float, float]:
    w, h = img.size
    samples: list[tuple[int, int, int]] = []
    inset = max(2, min(w, h) // 40)
    corners = [
        (inset, inset),
        (w - 1 - inset, inset),
        (inset, h - 1 - inset),
        (w - 1 - inset, h - 1 - inset),
    ]
    for cx, cy in corners:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                px = min(max(cx + dx, 0), w - 1)
                py = min(max(cy + dy, 0), h - 1)
                r, g, b, _ = img.getpixel((px, py))
                samples.append((r, g, b))
    n = len(samples)
    return (
        sum(s[0] for s in samples) / n,
        sum(s[1] for s in samples) / n,
        sum(s[2] for s in samples) / n,
    )


def remove_backdrop_bfs(
    img: Image.Image,
    inner_thresh: float = 42.0,
    outer_thresh: float = 110.0,
    outline_rgb: tuple[int, int, int] = (30, 41, 59),
) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    bg = sample_corner_color(rgba)
    pixels = rgba.load()

    visited = bytearray(w * h)
    removed = bytearray(w * h)
    queue: deque[tuple[int, int]] = deque()

    def try_seed(x: int, y: int) -> None:
        idx = y * w + x
        if visited[idx]:
            return
        r, g, b, _ = pixels[x, y]
        if rgb_dist((r, g, b), bg) <= inner_thresh:
            visited[idx] = 1
            queue.append((x, y))

    for x in range(w):
        try_seed(x, 0)
        try_seed(x, h - 1)
    for y in range(h):
        try_seed(0, y)
        try_seed(w - 1, y)

    while queue:
        x, y = queue.popleft()
        idx = y * w + x
        removed[idx] = 1
        pixels[x, y] = (0, 0, 0, 0)

        for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
            if 0 <= nx < w and 0 <= ny < h:
                nidx = ny * w + nx
                if not visited[nidx]:
                    r, g, b, _ = pixels[nx, ny]
                    if rgb_dist((r, g, b), bg) <= inner_thresh:
                        visited[nidx] = 1
                        queue.append((nx, ny))

    # Strip the faint JPEG ringing halo outside the dark navy outline by checking
    # luminance across a shallow BFS ring (never crossing solid dark outlines).
    fringe_queue: deque[tuple[int, int, int]] = deque()
    fringe_seen: set[tuple[int, int]] = set()

    for y in range(h):
        row = y * w
        for x in range(w):
            if not removed[row + x]:
                continue
            for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                if 0 <= nx < w and 0 <= ny < h and not removed[ny * w + nx]:
                    key = (nx, ny)
                    if key not in fringe_seen:
                        fringe_seen.add(key)
                        fringe_queue.append((nx, ny, 1))

    while fringe_queue:
        x, y, depth = fringe_queue.popleft()
        r, g, b, a = pixels[x, y]
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        spread = max(r, g, b) - min(r, g, b)

        # Solid dark outline pixels stop expansion immediately.
        if lum < 105:
            continue

        # Neutral light-grey JPEG halo outside the outline -> delete cleanly.
        if spread <= 32 and lum >= 155:
            removed[y * w + x] = 1
            pixels[x, y] = (0, 0, 0, 0)
            if depth < 6:
                for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1)):
                    if 0 <= nx < w and 0 <= ny < h and not removed[ny * w + nx]:
                        key = (nx, ny)
                        if key not in fringe_seen:
                            fringe_seen.add(key)
                            fringe_queue.append((nx, ny, depth + 1))
        elif depth <= 3 and spread <= 36 and lum >= 105:
            # Anti-aliased outer outline ramp: darken toward #1E293B and feather alpha.
            t = max(0.0, min(1.0, (160.0 - lum) / 55.0))
            blend = 1.0 - t * 0.4
            nr = int(round(r * (1.0 - blend) + outline_rgb[0] * blend))
            ng = int(round(g * (1.0 - blend) + outline_rgb[1] * blend))
            nb = int(round(b * (1.0 - blend) + outline_rgb[2] * blend))
            pixels[x, y] = (nr, ng, nb, int(round(a * t)))

    return rgba


def crop_pad_resize(img: Image.Image, target_size: int = 256, pad_ratio: float = 0.10) -> Image.Image:
    alpha = img.getchannel("A")
    # Threshold alpha > 10 for tight bounding box
    mask = alpha.point(lambda p: 255 if p > 10 else 0)
    bbox = mask.getbbox()
    if bbox is None:
        return img.resize((target_size, target_size), Image.Resampling.LANCZOS)

    cropped = img.crop(bbox)
    cw, ch = cropped.size
    max_side = max(cw, ch)
    padded_side = int(math.ceil(max_side / (1.0 - 2.0 * pad_ratio)))
    canvas = Image.new("RGBA", (padded_side, padded_side), (0, 0, 0, 0))
    offset_x = (padded_side - cw) // 2
    offset_y = (padded_side - ch) // 2
    canvas.paste(cropped, (offset_x, offset_y), cropped)
    return canvas.resize((target_size, target_size), Image.Resampling.LANCZOS)


def process_avatar(input_path: Path, output_path: Path) -> None:
    with Image.open(input_path) as raw:
        cutout = remove_backdrop_bfs(raw)
        final = crop_pad_resize(cutout, target_size=256, pad_ratio=0.10)
        output_path.parent.mkdir(parents=True, exist_ok=True)
        final.save(output_path, format="PNG", optimize=True)


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: python3 process_avatar.py <input> <output.png>", file=sys.stderr)
        return 1
    input_path = Path(sys.argv[1])
    output_path = Path(sys.argv[2])
    if not input_path.is_file():
        print(f"Input file not found: {input_path}", file=sys.stderr)
        return 1
    process_avatar(input_path, output_path)
    print(f"Processed {input_path} -> {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
