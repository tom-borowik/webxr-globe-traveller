#!/usr/bin/env python3
"""Render Globe Traveller's narration with Kokoro-82M to 64 kbps mono MP3.

    npm run voice                 # render clips whose script, voice or speed changed
    npm run voice -- --force      # render everything again
    npm run voice -- --only poi:paris/louvre --phonemes   # one clip, printing what Kokoro will say
    npm run voice:check           # only verify the files in public/audio

Reads src/data/narration.json; writes public/audio/<clip>.mp3 and public/audio/manifest.json.
Kokoro-82M (hexgrad, Apache 2.0), British English pipeline (misaki G2P, bundled espeak-ng), CPU.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
import warnings
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "src/data/narration.json"
OUT = ROOT / "public/audio"
MANIFEST = OUT / "manifest.json"

SAMPLE_RATE = 24_000  # Kokoro's native rate; LAME encodes it as MPEG-2 Layer III
BITRATE = 64  # kbps
GAP_S = 0.25  # between Kokoro's text chunks
EDGE_S = 0.2  # silence before and after each clip
PEAK_DBFS = -1.0
FORMAT = f"mp3-{BITRATE}k-mono-{SAMPLE_RATE}-v1"  # part of each clip's hash: change it to re-render all


def clip_file(clip_id: str) -> str:
    return clip_id.replace(":", "-").replace("/", "-") + ".mp3"


def clip_hash(text: str, voice: str, speed: float, kokoro_version: str) -> str:
    key = json.dumps({"text": text, "voice": voice, "speed": speed, "kokoro": kokoro_version, "format": FORMAT}, sort_keys=True)
    return hashlib.sha256(key.encode()).hexdigest()[:16]


# ── MP3 checks (no ffmpeg here: parse the frame headers) ───────────────────────────────────────────────

MPEG2_L3_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
MPEG2_RATES = [22050, 24000, 16000]


def inspect_mp3(data: bytes) -> dict:
    """Walk the frames: version, layer, bitrate(s), rate, channels and duration. Raises on anything unexpected."""
    i = 0
    if data[:3] == b"ID3":  # skip an ID3v2 tag if one is ever added
        i = 10 + ((data[6] & 0x7F) << 21 | (data[7] & 0x7F) << 14 | (data[8] & 0x7F) << 7 | (data[9] & 0x7F))
    frames, rates, bitrates, modes = 0, set(), set(), set()
    while i + 4 <= len(data):
        h = int.from_bytes(data[i : i + 4], "big")
        if (h >> 21) & 0x7FF != 0x7FF:
            raise ValueError(f"lost frame sync at byte {i}")
        version, layer = (h >> 19) & 3, (h >> 17) & 3
        if version != 0b10 or layer != 0b01:
            raise ValueError(f"not MPEG-2 Layer III (version bits {version:02b}, layer bits {layer:02b})")
        kbps = MPEG2_L3_KBPS[(h >> 12) & 0xF]
        rate = MPEG2_RATES[(h >> 10) & 3]
        padding = (h >> 9) & 1
        modes.add((h >> 6) & 3)
        rates.add(rate)
        bitrates.add(kbps)
        i += 72_000 * kbps // rate + padding
        frames += 1
    if not frames:
        raise ValueError("no MPEG frames")
    return {"frames": frames, "rates": rates, "bitrates": bitrates, "mono": modes == {3}, "duration": frames * 576 / max(rates)}


def check_file(path: Path) -> float:
    info = inspect_mp3(path.read_bytes())
    problems = []
    if info["rates"] != {SAMPLE_RATE}:
        problems.append(f"sample rate {info['rates']}")
    if info["bitrates"] != {BITRATE}:
        problems.append(f"bitrate {info['bitrates']} kbps")
    if not info["mono"]:
        problems.append("not mono")
    if info["duration"] < 1:
        problems.append(f"only {info['duration']:.2f} s")
    if problems:
        raise ValueError(f"{path.name}: {', '.join(problems)}")
    return info["duration"]


# ── Rendering ──────────────────────────────────────────────────────────────────────────────────────────


def render(pipeline, text: str, voice: str, speed: float):
    import numpy as np

    parts = []
    for result in pipeline(text, voice=voice, speed=speed, split_pattern=r"\n+"):
        if result.audio is not None:
            parts.append(result.audio.detach().cpu().numpy().astype(np.float32))
    if not parts:
        raise RuntimeError("Kokoro produced no audio")
    gap = np.zeros(int(GAP_S * SAMPLE_RATE), np.float32)
    edge = np.zeros(int(EDGE_S * SAMPLE_RATE), np.float32)
    joined = [edge]
    for k, p in enumerate(parts):
        if k:
            joined.append(gap)
        joined.append(p)
    joined.append(edge)
    audio = np.concatenate(joined)
    peak = float(np.max(np.abs(audio)))
    rms = float(np.sqrt(np.mean(audio**2)))
    if peak < 1e-3 or rms < 1e-4:
        raise RuntimeError(f"audio is silent (peak {peak:.5f}, rms {rms:.5f})")
    audio *= (10 ** (PEAK_DBFS / 20)) / peak
    return (np.clip(audio, -1, 1) * 32767).astype(np.int16)


def encode_mp3(pcm) -> bytes:
    import lameenc

    enc = lameenc.Encoder()
    enc.set_bit_rate(BITRATE)
    enc.set_in_sample_rate(SAMPLE_RATE)
    enc.set_channels(1)
    enc.set_quality(2)  # 2 = high quality, slower
    return bytes(enc.encode(pcm.tobytes()) + enc.flush())


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--force", action="store_true", help="render every clip again")
    ap.add_argument("--only", action="append", default=[], help="clip id(s) to render")
    ap.add_argument("--phonemes", action="store_true", help="print the phonemes Kokoro will speak")
    ap.add_argument("--check", action="store_true", help="only verify the files listed in the manifest")
    args = ap.parse_args()

    scripts = json.loads(SCRIPTS.read_text())
    voice, speed = scripts["voice"], float(scripts.get("speed", 1.0))
    clips: dict[str, dict] = scripts["clips"]
    manifest = json.loads(MANIFEST.read_text()) if MANIFEST.exists() else {"clips": {}}
    OUT.mkdir(parents=True, exist_ok=True)

    if args.check:
        bad = 0
        for cid in clips:
            entry = manifest["clips"].get(cid)
            try:
                if not entry:
                    raise ValueError("not rendered (run npm run voice)")
                d = check_file(OUT / entry["file"])
                print(f"ok   {cid:34} {d:5.1f} s")
            except Exception as err:  # noqa: BLE001
                bad += 1
                print(f"FAIL {cid:34} {err}")
        return 1 if bad else 0

    warnings.filterwarnings("ignore")
    import kokoro
    from kokoro import KPipeline

    version = getattr(kokoro, "__version__", "unknown")
    todo = [c for c in clips if (not args.only or c in args.only)]
    stale = [c for c in todo if args.force or manifest["clips"].get(c, {}).get("hash") != clip_hash(clips[c]["text"], voice, speed, version) or not (OUT / clip_file(c)).exists()]
    if not stale and not args.phonemes:
        print(f"all {len(todo)} clips up to date")
        return 0

    pipeline = KPipeline(lang_code="b", repo_id="hexgrad/Kokoro-82M")  # 'b' = British English
    for cid in todo:
        text = clips[cid]["text"]
        if args.phonemes:
            phonemes = " / ".join(r.phonemes for r in pipeline(text, voice=voice, speed=speed, split_pattern=r"\n+", model=False))
            print(f"\n{cid}\n  {phonemes}")
        if cid not in stale:
            continue
        pcm = render(pipeline, text, voice, speed)
        data = encode_mp3(pcm)
        path = OUT / clip_file(cid)
        path.write_bytes(data)
        duration = check_file(path)
        manifest["clips"][cid] = {"file": path.name, "hash": clip_hash(text, voice, speed, version), "duration": round(duration, 2), "bytes": len(data)}
        print(f"rendered {cid:34} {duration:5.1f} s  {len(data) / 1024:6.1f} KB")

    # drop clips whose script was removed
    for cid in list(manifest["clips"]):
        if cid not in clips:
            (OUT / manifest["clips"][cid]["file"]).unlink(missing_ok=True)
            del manifest["clips"][cid]
    manifest.update({"voice": voice, "speed": speed, "model": f"Kokoro-82M (kokoro {version})", "format": FORMAT})
    manifest["clips"] = dict(sorted(manifest["clips"].items()))
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    total = sum(c["bytes"] for c in manifest["clips"].values())
    print(f"manifest: {len(manifest['clips'])} clips, {total / 1e6:.1f} MB, {sum(c['duration'] for c in manifest['clips'].values()):.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
