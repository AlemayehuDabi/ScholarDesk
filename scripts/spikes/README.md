# Phase 0 spikes: results

Run with `source scripts/dev-env.sh` then `python scripts/spikes/<name>.py` (repo-local env, nothing global).

| Spike | Script | Result (Linux x86-64, Python 3.12) |
|---|---|---|
| Hybrid retrieval baseline | `spike_retrieval.py` | **Pass.** sqlite-vec + FTS5 + RRF found the right page for 4/4 queries with a hashing embedder (no model). |
| Encrypted vault | `spike_sqlcipher.py` | **Pass.** `sqlcipher3` encrypts the file and `sqlite-vec` loads into the SQLCipher build. |
| Templates / RTL | `spike_render.py` | **Pass.** Typst renders Arabic RTL (shaped, right-aligned) plus math; python-pptx drives named master layouts. Typst used a *system* Arabic font: the app must bundle and pass its own fonts. |
| Sidecar packaging | `scripts/build-sidecar.py --full` | **Feasible only with changes.** First measurement: 1,135 MB uncompressed / 251 MB compressed (over budget before llama-server). Causes: opencv from RapidOCR (~290 MB), 90 MB of unused CSL styles. After D-010 (OCR as optional component, 4 CSL styles): **527 MB / 171 MB compressed**, about 200 MB with llama-server and the shell, under the 250 MB budget. |
| Small-model structured output | `backend/tests/test_real_llama.py` (opt-in) | **Pass.** Real `llama-server` (b13077, CPU) + Qwen3 1.7B Q4_K_M: JSON-schema-constrained outlines valid 3/3, streaming replies clean of `<think>` blocks, French works, catalog checksum recognised on import. Run with `SCHOLARDESK_TEST_LLAMA=1`. |

Open items found: Typst bundles its own fonts (84 MB native module); the e5 ONNX int8 variant on the Hub targets AVX512-VNNI, so the embedding variant must be chosen and verified on older CPUs in Phase 3.
