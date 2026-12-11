#!/usr/bin/env python3
"""Bake a 3D photo gallery, step 2: resize each photo and estimate its depth.

    npm run gallery -- krakow/schindler-factory     # fetch-gallery.mjs, then this
    uv run --project tools/depth python tools/depth/depth.py public/gallery/krakow-schindler-factory [--force]

For every entry of <dir>/manifest.json: NN.jpg is scaled to at most 1600 px on its long side (JPEG q82),
and NN-depth.png gets a depth map: 8-bit grey, at most 512 px, near = white, slightly smoothed so the
relief has no hard tears. The manifest gains w/h and a hash so unchanged photos are skipped.

Model: Depth Anything V2 Small (depth-anything/Depth-Anything-V2-Small-hf), Apache-2.0.
Do not switch to the Base/Large checkpoints: they are CC BY-NC 4.0 (non-commercial).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

MODEL = "depth-anything/Depth-Anything-V2-Small-hf"
PHOTO_MAX = 1600
DEPTH_MAX = 512
FORMAT = "da2s-p2p98-blur1.2-v1"  # part of the hash: change it to re-render every depth map


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("dir", type=Path)
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    man_path = a.dir / "manifest.json"
    manifest = json.loads(man_path.read_text())
    pipe = None
    for e in manifest:
        photo = a.dir / e["src"]
        im = Image.open(photo)
        im.load()
        if max(im.size) > PHOTO_MAX:
            im = im.convert("RGB")
            im.thumbnail((PHOTO_MAX, PHOTO_MAX), Image.LANCZOS)
            im.save(photo, "JPEG", quality=82, optimize=True, progressive=True)
            print(f"  {e['src']}: resized to {im.size[0]}×{im.size[1]}")
        e["w"], e["h"] = im.size
        h = hashlib.sha256(photo.read_bytes() + FORMAT.encode()).hexdigest()[:16]
        depth = a.dir / e["depth"]
        if not a.force and e.get("depthHash") == h and depth.exists():
            continue
        if pipe is None:
            import torch
            from transformers import pipeline

            torch.set_num_threads(max(1, torch.get_num_threads()))
            pipe = pipeline("depth-estimation", model=MODEL, device="cpu")
        out = pipe(im.convert("RGB"))
        d = out["predicted_depth"].squeeze().float().numpy()  # relative inverse depth: larger = nearer
        lo, hi = np.percentile(d, 2), np.percentile(d, 98)
        d = np.clip((d - lo) / max(hi - lo, 1e-6), 0, 1)
        g = Image.fromarray((d * 255).astype(np.uint8), "L").resize(im.size, Image.BICUBIC)
        g.thumbnail((DEPTH_MAX, DEPTH_MAX), Image.LANCZOS)
        g = g.filter(ImageFilter.GaussianBlur(1.2))
        g.save(depth, "PNG", optimize=True)
        e["depthHash"] = h
        print(f"  {e['depth']}: {g.size[0]}×{g.size[1]}")
    man_path.write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(f"wrote {man_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
