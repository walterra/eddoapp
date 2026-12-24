"""Synthesizes an original sectioned electronic score from the picture timeline."""
import json
from pathlib import Path

import numpy as np
from scipy.io.wavfile import write
from scipy.signal import butter, sosfilt

HERE = Path(__file__).resolve().parent
CONFIG = json.loads((HERE / 'timeline.json').read_text())
RATE = 48000
DURATION = CONFIG['duration']
rng = np.random.default_rng(18)
music = np.zeros(int(DURATION * RATE))
drums = np.zeros_like(music)


def add(bus, sound, start, gain=1):
    offset = int(start * RATE)
    count = min(len(sound), len(bus) - offset)
    if count > 0:
        bus[offset:offset + count] += sound[:count] * gain


def tone(freq, duration, decay):
    t = np.arange(int(duration * RATE)) / RATE
    attack = np.minimum(t / 0.012, 1)
    return (np.sin(2 * np.pi * freq * t) + 0.22 * np.sin(2 * np.pi * freq * 2.003 * t)) * np.exp(-t * decay) * attack


# Sparse setup, full demonstrations, thinned reading section, accelerating recap.
for beat in np.arange(0, 31.5, 0.5):
    local = np.arange(int(0.3 * RATE)) / RATE
    kick = np.sin(2 * np.pi * (48 * local + 4 * (1 - np.exp(-local * 35)))) * np.exp(-local * 18)
    if beat >= 3 and not (15 <= beat < 21 and beat % 1):
        add(drums, kick, beat, 0.34)
    note = [110, 110, 130.81, 98][int(beat / 3) % 4]
    add(music, tone(note, 0.46, 8), beat, 0.13 if 15 <= beat < 21 else 0.21)
    if beat >= 3:
        noise = rng.normal(size=int(RATE * 0.08))
        hat = sosfilt(butter(2, 7000, fs=RATE, btype='highpass', output='sos'), noise)
        hat *= np.exp(-np.arange(len(hat)) / (RATE * 0.014))
        add(drums, hat, beat + 0.25, 0.07)
    if beat >= CONFIG['burst']:
        add(music, tone(note * 4, 0.2, 22), beat + 0.125, 0.07)
        add(music, tone(note * 6, 0.2, 22), beat + 0.375, 0.05)

for cue in CONFIG['cuts'][1:-1]:
    if cue < CONFIG['withdraw']:
        add(music, tone(440 if cue % 2 else 523.25, 1.5, 3), cue, 0.12)

# Duck the musical bus under kick attacks, then silence every bus before the logo.
for beat in np.arange(3, 31.5, 0.5):
    start = int(beat * RATE)
    length = int(0.18 * RATE)
    music[start:start + length] *= np.linspace(0.55, 1, length)
mono = music + drums
withdraw, logo = int(CONFIG['withdraw'] * RATE), int(CONFIG['logo'] * RATE)
mono[withdraw - 960:withdraw] *= np.linspace(1, 0, 960)
mono[withdraw:logo] = 0
for freq in [130.81, 261.63, 392, 523.25]:
    add(mono, tone(freq, 6, 0.85), CONFIG['logo'], 0.15)
mono[-RATE:] *= np.linspace(1, 0, RATE)
mono = sosfilt(butter(2, 28, fs=RATE, btype='highpass', output='sos'), mono)
mono = np.tanh(mono)
stereo = np.column_stack([mono, mono * 0.97 + np.roll(mono, 480) * 0.03])
stereo *= 0.7 / max(np.max(np.abs(stereo)), 0.001)
write(HERE / 'runtime' / 'soundtrack.wav', RATE, (stereo * 32767).astype(np.int16))
