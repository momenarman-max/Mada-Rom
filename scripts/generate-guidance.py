"""Rebuild local WAV cues with the Piper models documented in docs/voice.md."""
import json
from pathlib import Path
import subprocess
import sys
import wave

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / ".tools/voice-py"))

from piper_tts import PiperVoice, SynthesisConfig

MODELS = {"ar": "arabic-emirati-female-model", "en": "en_US-ljspeech-medium"}
CUES = {
    "ar": {"ready": "اُثْبُتْ في وضعية البداية.", "start": "اِبْدَأ الحركة الآن.", "done": "انتهى القياس."},
    "en": {"ready": "Hold the start position.", "start": "Begin the movement now.", "done": "Measurement complete."},
}


def build(language, movements):
    model_path = ROOT / ".tools/voices" / (MODELS[language] + ".onnx")
    voice = PiperVoice.load(model_path)
    config = SynthesisConfig(
        volume=0.88, noise_scale=0.50, noise_w_scale=0.32,
        length_scale=0.99, sentence_silence=0.14,
    )
    output = ROOT / "public/guidance" / language
    output.mkdir(parents=True, exist_ok=True)
    cues = {**CUES[language], **{str(m["id"]): m["instruction"][language] for m in movements}}
    for name, text in cues.items():
        path = output / (name + ".wav")
        with wave.open(str(path), "wb") as wav:
            voice.synthesize_wav(text.replace("90°", "ninety degrees"), wav, config)
        with wave.open(str(path), "rb") as wav:
            duration = wav.getnframes() / wav.getframerate()
            if duration < 0.3 or duration > 20:
                raise ValueError(f"Check {path} duration: {duration}")
            print(f"{language}/{name}.wav {duration:.2f}s", flush=True)


if __name__ == "__main__":
    catalog = subprocess.check_output([
        "node", "--import", "tsx", "-e",
        "process.stdout.write(JSON.stringify(require('./lib/catalog.ts').movements))",
    ], cwd=ROOT)
    movements = json.loads(catalog)
    if [m["id"] for m in movements] != list(range(1, 45)):
        raise ValueError("Missing movement or changed order")
    for language in MODELS:
        build(language, movements)
