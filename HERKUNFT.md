# Herkunft übernommener Teile

`packages/core` und `packages/importer` stammen aus backsAIde (AGPL-3.0-or-later, gleicher Rechteinhaber),
Stand Commit `c048df0` (Version 9.2.0, Zweig `feat/9.1.0-probeserver`).

Entfernt, weil Home sie nicht braucht: `core/src/ext` (Erweiterungs-Schnittstelle des Servers), `mail.ts`,
`hilfe.ts`, `modules.ts`, `mcp-servers.ts`, `vorgaenge.ts` sowie die Server-Konstanten in `core/src/index.ts`.

## Texterkennung

`packages/ui/reader/*.traineddata` sind unveränderte Dateien aus
[tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0) (Apache 2.0), SHA-256
`19d219bb…2cdb22d` (deu) und `7d4322bd…7170b2` (eng). Erkennung: tesseract.js-core, PDF: pdf.js, beide Apache 2.0.

## Module, die auf Wunsch geladen werden

Sie liegen nicht im Paket. Das Programm holt sie auf Klick direkt beim Anbieter und prüft Größe und Prüfsumme.

- **Sprachnotiz, Sprachmodell:** [Parakeet TDT 0.6B v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) von NVIDIA,
  Lizenz [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), ohne Gewähr. Geändert: von
  [ggml-org](https://huggingface.co/ggml-org/parakeet-GGUF) in ein anderes Format umgewandelt und verkleinert (q4_k).
- **Sprachnotiz, Programm:** [whisper.cpp](https://github.com/ggml-org/whisper.cpp) b5907 von The ggml authors, MIT-Lizenz.
- **Suche nach Bedeutung, Sprachmodell:** [EmbeddingGemma 2](https://huggingface.co/google/embeddinggemma-2) von Google,
  Lizenz Apache 2.0. Geändert: von [ggml-org](https://huggingface.co/ggml-org/embeddinggemma-2-GGUF) umgewandelt und
  verkleinert (Q8_0).
- **Suche nach Bedeutung, Programm:** [llama.cpp](https://github.com/ggml-org/llama.cpp) b13721 von The ggml authors,
  MIT-Lizenz, darin LLVM OpenMP (Apache 2.0 mit LLVM-Ausnahme, Lizenztext liegt bei).
