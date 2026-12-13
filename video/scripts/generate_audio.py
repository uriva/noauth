#!/usr/bin/env python3
"""Generate per-scene voiceover (via edge-tts) and subtle studio SFX/music bed,
then compute exact frame timings and write src/timeline.ts."""

import json
import math
import os
import random
import struct
import subprocess
import wave

BASE_DIR = "/home/uri/uriva/noauth/video"
AUDIO_DIR = os.path.join(BASE_DIR, "public", "audio")
os.makedirs(AUDIO_DIR, exist_ok=True)

FPS = 30
VOICE = "en-US-AndrewMultilingualNeural"
RATE = "+4%"

SCENES = [
    {
        "id": "scene1_call",
        "text": "Your phone rings. It sounds just like someone you trust. Same voice. Same number on the screen.",
        "lead_in_sec": 0.45,
        "tail_pad_sec": 0.55,
    },
    {
        "id": "scene2_voice_clone",
        "text": "Three seconds of audio from a voicemail or social clip is all it takes to clone a voice in real time.",
        "lead_in_sec": 0.35,
        "tail_pad_sec": 0.65,
    },
    {
        "id": "scene3_deepfake",
        "text": "And on video calls, live face swaps look and move just like the real person. Seeing and hearing isn't proof anymore.",
        "lead_in_sec": 0.35,
        "tail_pad_sec": 0.85,
    },
    {
        "id": "scene4_noauth_intro",
        "text": "You need a way to prove you're really you. Meet NoAuth.",
        "lead_in_sec": 0.45,
        "tail_pad_sec": 0.75,
    },
    {
        "id": "scene5_key_bio",
        "text": "NoAuth creates a cryptographic key pair: a public key and a private key. Put your public key in your Instagram or X bio, or a public post. Anyone can read it, but only you hold the private pair.",
        "lead_in_sec": 0.35,
        "tail_pad_sec": 0.75,
    },
    {
        "id": "scene6_im_verify",
        "text": "So when you're talking on chat, a call, or video, you can prove it's really you by sending a quick six-digit code. They check it on NoAuth, match it to the public key in your bio, and know it's really you.",
        "lead_in_sec": 0.35,
        "tail_pad_sec": 0.90,
    },
    {
        "id": "scene6b_developers",
        "text": "And if you're an app developer, there's also a free API — no platform gatekeepers needed.",
        "lead_in_sec": 0.25,
        "tail_pad_sec": 0.65,
    },
    {
        "id": "scene7_outro",
        "text": "Before you trust a voice or a face, verify it. NoAuth.",
        "lead_in_sec": 0.40,
        "tail_pad_sec": 2.20,
    },
]

TRANSITION_FRAMES = 10


def ffprobe_duration(path: str) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            path,
        ],
        text=True,
    ).strip()
    return float(out)


def generate_voiceovers():
    timings = []
    for sc in SCENES:
        mp3_path = os.path.join(AUDIO_DIR, f"{sc['id']}.mp3")
        if not os.path.exists(mp3_path):
            cmd = [
                "uvx",
                "edge-tts",
                "--voice",
                VOICE,
                f"--rate={RATE}",
                "--text",
                sc["text"],
                "--write-media",
                mp3_path,
            ]
            subprocess.run(cmd, check=True)
        dur = ffprobe_duration(mp3_path)
        lead_frames = round(sc["lead_in_sec"] * FPS)
        audio_frames = math.ceil(dur * FPS)
        tail_frames = round(sc["tail_pad_sec"] * FPS)
        total_frames = lead_frames + audio_frames + tail_frames
        timings.append(
            {
                "id": sc["id"],
                "file": f"audio/{sc['id']}.mp3",
                "audioDurationSec": round(dur, 3),
                "leadInFrames": lead_frames,
                "durationInFrames": total_frames,
            }
        )
        print(f"VO {sc['id']}: {dur:.2f}s -> {total_frames} frames ({total_frames/FPS:.2f}s)")
    return timings


def write_wav(path: str, samples: list[float], sample_rate: int = 44100):
    with wave.open(path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        clamped = [max(-1.0, min(1.0, s)) for s in samples]
        data = struct.pack("<" + "h" * len(clamped), *[int(s * 32767) for s in clamped])
        wf.writeframes(data)


def to_clean_mp3(wav_path: str, mp3_path: str, af_filter: str = ""):
    cmd = ["ffmpeg", "-y", "-i", wav_path]
    if af_filter:
        cmd += ["-af", af_filter]
    cmd += ["-codec:a", "libmp3lame", "-b:a", "192k", mp3_path]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    os.remove(wav_path)


def generate_sfx_and_bed(total_sec: float, shift_sec: float):
    sr = 44100

    # 1. Subtle dark ambient synth bed (tense minor drone -> warm open fifth/ninth chord at shift_sec)
    n_bed = int((total_sec + 1.0) * sr)
    bed = [0.0] * n_bed
    # Act 1 chord: D2 (73.42), A2 (110.0), Eb3 (155.56) subtle tension
    act1_freqs = [(73.42, 0.35), (110.0, 0.20), (146.83, 0.12), (155.56, 0.08)]
    # Act 2 chord: C2 (65.41), G2 (98.0), D3 (146.83), E3 (164.81), B3 (246.94) warm open clarity
    act2_freqs = [(65.41, 0.32), (98.0, 0.22), (146.83, 0.14), (196.0, 0.09), (246.94, 0.05)]

    for i in range(n_bed):
        t = i / sr
        # Smooth crossfade between act 1 and act 2 around shift_sec
        blend = max(0.0, min(1.0, (t - (shift_sec - 0.6)) / 1.4))
        # Smooth S-curve
        blend = blend * blend * (3 - 2 * blend)

        # Gentle breathing LFO
        lfo = 0.82 + 0.18 * math.sin(2 * math.pi * 0.22 * t)
        # Subtle pulse in act 1
        pulse = 1.0 + (1.0 - blend) * 0.15 * math.sin(2 * math.pi * 1.4 * t)

        s1 = sum(amp * math.sin(2 * math.pi * f * t + 0.3 * math.sin(0.5 * t)) for f, amp in act1_freqs)
        s2 = sum(amp * math.sin(2 * math.pi * f * t + 0.2 * math.sin(0.35 * t)) for f, amp in act2_freqs)

        # Fade in and fade out
        env = 1.0
        if t < 1.2:
            env = t / 1.2
        elif t > total_sec - 2.0:
            env = max(0.0, (total_sec - t) / 2.0)

        bed[i] = ((1.0 - blend) * s1 * pulse + blend * s2) * lfo * env * 0.32

    bed_wav = os.path.join(AUDIO_DIR, "ambient_bed.wav")
    write_wav(bed_wav, bed, sr)
    to_clean_mp3(
        bed_wav,
        os.path.join(AUDIO_DIR, "ambient_bed.mp3"),
        "lowpass=f=650,aecho=0.8:0.7:60:0.25",
    )

    # 2. Soft phone ring/haptic pulse
    dur = 1.6
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        # Two gentle warm chimes at 0.0s and 0.42s
        v = 0.0
        for onset in (0.05, 0.42):
            dt = t - onset
            if 0 <= dt < 0.38:
                env = math.sin(math.pi * min(1.0, dt / 0.02)) * math.exp(-dt * 9.5)
                v += env * (0.55 * math.sin(2 * math.pi * 523.25 * dt) + 0.35 * math.sin(2 * math.pi * 659.25 * dt))
        s.append(v * 0.45)
    w = os.path.join(AUDIO_DIR, "sfx_call_pulse.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_call_pulse.mp3"), "lowpass=f=2400")

    # 3. Digital clone glitch + sub drop
    dur = 1.1
    random.seed(42)
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        # Pitch-falling sub drop
        sub_f = 135 * math.exp(-t * 2.8) + 42
        sub = math.sin(2 * math.pi * sub_f * t) * math.exp(-t * 3.8) * 0.55
        # Short crisp gated digital shimmer bursts
        glitch = 0.0
        if 0.04 < t < 0.32:
            gate = 1.0 if int(t * 48) % 2 == 0 else 0.15
            glitch = (random.uniform(-1, 1) * 0.25 + math.sin(2 * math.pi * 1180 * t) * 0.18) * gate * math.exp(-t * 6.0)
        s.append((sub + glitch) * 0.65)
    w = os.path.join(AUDIO_DIR, "sfx_glitch_clone.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_glitch_clone.mp3"), "lowpass=f=3200")

    # 4. Subtle scanner sweep for video deepfake mesh
    dur = 1.8
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        env = math.sin(math.pi * t / dur)
        f = 240 + 420 * (t / dur)
        v = (0.45 * math.sin(2 * math.pi * f * t) + 0.2 * math.sin(2 * math.pi * (f * 1.503) * t)) * env * 0.22
        s.append(v)
    w = os.path.join(AUDIO_DIR, "sfx_scan_sweep.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_scan_sweep.mp3"), "bandpass=f=700:width_type=h:w=900")

    # 5. Clean NoAuth shift reveal swell
    dur = 1.4
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        env = (min(1.0, t / 0.15) ** 1.5) * math.exp(-max(0.0, t - 0.15) * 3.0)
        v = (
            0.5 * math.sin(2 * math.pi * 130.81 * t)
            + 0.3 * math.sin(2 * math.pi * 196.0 * t)
            + 0.2 * math.sin(2 * math.pi * 392.0 * t)
        ) * env * 0.45
        s.append(v)
    w = os.path.join(AUDIO_DIR, "sfx_shift_reveal.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_shift_reveal.mp3"), "lowpass=f=1800,aecho=0.8:0.6:55:0.3")

    # 6. Tactile 6-digit code UI ticks
    dur = 1.2
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        v = 0.0
        for idx in range(6):
            onset = 0.05 + idx * 0.11 + (0.07 if idx >= 3 else 0.0)
            dt = t - onset
            if 0 <= dt < 0.09:
                env = math.exp(-dt * 48)
                freq = 820 + idx * 55
                v += math.sin(2 * math.pi * freq * dt) * env * 0.30
        s.append(v)
    w = os.path.join(AUDIO_DIR, "sfx_code_ticks.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_code_ticks.mp3"), "lowpass=f=3200")

    # 7. Emerald verified harmonic chime (Apple-Pay-like crisp two-note bell)
    dur = 1.8
    s = []
    for i in range(int(dur * sr)):
        t = i / sr
        v = 0.0
        # Note 1: E5 (659.25), Note 2: B5 (987.77)
        for onset, freq in ((0.02, 659.25), (0.14, 987.77)):
            dt = t - onset
            if dt >= 0:
                env = min(1.0, dt / 0.008) * math.exp(-dt * 4.2)
                v += env * (
                    0.55 * math.sin(2 * math.pi * freq * dt)
                    + 0.22 * math.sin(2 * math.pi * freq * 2.0 * dt) * math.exp(-dt * 6.0)
                    + 0.12 * math.sin(2 * math.pi * freq * 3.0 * dt) * math.exp(-dt * 10.0)
                )
        s.append(v * 0.42)
    w = os.path.join(AUDIO_DIR, "sfx_verified.wav")
    write_wav(w, s, sr)
    to_clean_mp3(w, os.path.join(AUDIO_DIR, "sfx_verified.mp3"), "lowpass=f=4500,aecho=0.8:0.65:45:0.25")
    print("All SFX and ambient bed generated.")


def write_timeline_ts(timings):
    # Compute total frames with TransitionSeries overlap
    n_transitions = len(timings) - 1
    total_frames = sum(t["durationInFrames"] for t in timings) - n_transitions * TRANSITION_FRAMES

    # Compute start frame of each scene in the global timeline
    cursor = 0
    for idx, t in enumerate(timings):
        t["startFrame"] = cursor
        cursor += t["durationInFrames"] - (TRANSITION_FRAMES if idx < n_transitions else 0)

    shift_frame = timings[3]["startFrame"]  # scene4_noauth_intro
    generate_sfx_and_bed(total_frames / FPS, shift_frame / FPS)

    os.makedirs(os.path.join(BASE_DIR, "src"), exist_ok=True)
    ts_path = os.path.join(BASE_DIR, "src", "timeline.ts")
    with open(ts_path, "w") as f:
        f.write("// Auto-generated by scripts/generate_audio.py\n")
        f.write(f"export const FPS = {FPS};\n")
        f.write(f"export const TRANSITION_FRAMES = {TRANSITION_FRAMES};\n")
        f.write(f"export const TOTAL_DURATION_FRAMES = {total_frames};\n\n")
        f.write("export const SCENES = {\n")
        for t in timings:
            f.write(f"  {t['id']}: {json.dumps(t)},\n")
        f.write("} as const;\n")
    print(f"Wrote {ts_path}: total {total_frames} frames ({total_frames/FPS:.2f}s)")


if __name__ == "__main__":
    timings = generate_voiceovers()
    write_timeline_ts(timings)
