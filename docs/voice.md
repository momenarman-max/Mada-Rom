# Spoken guidance

تحتوي الملفات على إرشادات عامة مُولّدة محليًا. لا تحتوي على صوت المريض أو بيانات الزيارة. لوحظت أخطاء نطق في بعض الكلمات العربية. يُفضّل استخدام صوت عربي محلي واضح إذا كان متاحًا، وإبقاء التعليمات المكتوبة ظاهرة، ومراجعة المعالج للتوجيه قبل التطبيق.

Each of `public/guidance/ar` and `public/guidance/en` holds 44 movement instructions indexed by [catalog ID](../lib/catalog.ts) and three brief cues, `ready.wav`, `start.wav` and `done.wav`. These generic files were synthesized offline from the static catalog. No patient data, microphone capture or external speech service was involved. They are separate from voice commands.

All 94 outputs were checked for distinct non-silent PCM data, intact frames and duration. They use 22,050 Hz mono 16-bit PCM. The longest clip is about 8.6 seconds. Only selected samples were auditioned. The Arabic voice sometimes mispronounces words, including clinical terms. Use the visible instruction as the primary guide and have a fluent clinician review playback before clinical use.

## Attribution

- [Piper](https://github.com/OHF-Voice/piper1-gpl) version 1.9.2 generated the WAVs locally. Its [GPLv3 license](https://github.com/OHF-Voice/piper1-gpl/blob/main/COPYING) applies to the synthesis software. The web assets contain synthesized speech only. No engine, voice weights or source recordings are bundled with them.
- Arabic uses the female Emirati Piper model by [vadimbelsky](https://huggingface.co/vadimbelsky/arabic-emirati-female-piper), marked MIT by its publisher. The model card does not identify the original training dataset.
- English uses [rhasspy’s US English LJ Speech voice](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/MODEL_CARD) from the MIT-tagged Piper voices repository. The [LJ Speech dataset](https://keithito.com/LJ-Speech-Dataset/) credits Linda Johnson and Keith Ito and is public domain in the US.

## Rebuilding locally

Run from the repository root after installing the project’s JavaScript dependencies. Install Piper outside the application in the ignored `.tools` directory using `py -3.11 -m pip install --target .tools/voice-py piper-tts==1.9.2`. Place the following pairs in `.tools/voices`.

| File | SHA-256 |
| --- | --- |
| [arabic-emirati-female-model.onnx](https://huggingface.co/vadimbelsky/arabic-emirati-female-piper/tree/main) | `1578A9B27D01A0626227225B148179628B770607DD61BDBBC41865BD399106B1` |
| arabic-emirati-female-model.onnx.json | `FE31710D91B1D3F7022CC2396D34AD8E2D22CD424CD861409F8C916B86F35049` |
| [en_US-ljspeech-medium.onnx](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/ljspeech/medium) | `6F52A751E2349ABE7A76735EB09DC1875298C77EA2342FFD2FEF79FF81B87F22` |
| en_US-ljspeech-medium.onnx.json | `141D612CC0A95ED7EFC1CA936B845C2364967F2E9217C5DBFCF69FC4D6C65860` |

Run `py -3.11 -X utf8 scripts/generate-guidance.py` to regenerate the files offline. The generator expands the English degree symbol and supplies short Arabic vowel cues for pronunciation. It overwrites the generated WAVs. Synthesis can vary between runs. Review the results again after changes to the catalog, engine or voices.
