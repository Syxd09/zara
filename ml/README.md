# Jiwa local speech and intent evaluation

Run `npm run test:ml` from the repository root to check the installed models offline.
Run `npm run start:shadow` to start a development session with local predictions alongside the normal voice pipeline. If Jiwa is already running, its existing instance keeps its original settings.

The worker observes incoming transcript revisions and 16 kHz microphone frames. It cannot call desktop tools. It returns metadata only. The development console shows the proposed route, inference time and audio window counts. The worker does not store recordings or transcripts. Existing provider access, history and desktop logging are unchanged. The ordinary start command and release builds do not load the models.

## Reproduce the local assets

On Windows with Node 22 and Python 3.13, run these commands from the repository root.

```powershell
npm.cmd ci --prefix ml --ignore-scripts
node ml/fetch.js
py -3.13 -m venv vendor/jiwa-ml/venv
.\vendor\jiwa-ml\venv\Scripts\python.exe -m pip install --only-binary=:all: -r ml/requirements.txt
.\vendor\jiwa-ml\venv\Scripts\python.exe ml/train.py
npm.cmd run test:ml
```

The model weights, training data, Python environment and generated heads live under the ignored `vendor/jiwa-ml` directory. Training writes `heads.json` and `metrics.json`. Inference uses CPU ONNX Runtime and the generated heads, and does not need Python. Files are pinned and verified by SHA-256 in `fetch.js`. No external model code is loaded. If a checksum fails, inspect the changed asset before replacing it.

## Data and implementation

- [Google Research Hinglish-TOP](https://github.com/google-research-datasets/Hinglish-TOP-Dataset) supplies human-annotated English and code-switched pairs under Apache 2.0. The loader samples intent groups, keeps pairs together, and reserves duplicate queries for evaluation first. It maps five task groups and an other class. Public slot labels only cover extracted recipients here. Public commands have been treated as complete.
- `examples.py` adds separate Jiwa templates for desktop tasks, partial instructions, corrections and negations. Names and phrasing vary by split. Variants are correlated. Scores on these examples do not measure spontaneous speech.
- [Multilingual MiniLM](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2) is a frozen quantized sentence encoder. See the [original model card](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) for Apache 2.0 licensing. Three PyTorch linear heads predict one intent, one transcript state and BIO tags. The first two also use shared lexical features from `cues.json`. Temperature selection uses the validation split. The encoder is not fine-tuned.
- [Silero VAD v6.2](https://github.com/snakers4/silero-vad/tree/v6.2) runs in the same worker. Its MIT license is saved alongside the weights. The 500 ms ring bounds pending 20 ms audio blocks. Silero sees 32 ms windows with 64 samples of preceding context. Overflow resets recurrent state. The original microphone stream continues independently.
- The offline benchmark uses the same public [speech recording](https://github.com/ggml-org/whisper.cpp/blob/96ec4d9823e9d0211944172da35f9f29134af990/samples/jfk.wav) as Jiwa's Whisper test and silent frames. It checks timing and basic discrimination. It does not test the user's microphone or a cloud response.

## Interpretation

The 3,925 training examples include 1,229 sampled public queries and 2,696 Jiwa examples. Validation has 588 queries. Evaluation has 817, including 131 template-based examples. The evaluation set was examined during development and reused to compare two revisions. A new independent speech evaluation is needed before enabling predictions to control actions.

| Measure | First run | With lexical features and more training examples |
|---|---:|---:|
| Intent accuracy | 76.87% | 82.01% |
| Intent macro F1 | 0.648 | 0.726 |
| State macro F1 | 0.348 | 0.585 |
| Entity token macro F1 excluding O | 0.449 | 0.453 |

The model still misses names and negations. For example, the classifier alone labels "mail mat bhejna" complete. The separate request policy records the explicit refusal to send and the suggested route stays on hold. Model scores never authorize a send. The system has no learned multi-turn reference resolution or reliable account identification.

Before expanding beyond shadow mode, evaluate independent natural Hinglish samples, pauses, interruptions, noisy rooms, entity swaps and speaker disjoint test cases. Measure speech end to first audible reply, error rates and actual Electron memory overhead separately from the CPU microbenchmark.
