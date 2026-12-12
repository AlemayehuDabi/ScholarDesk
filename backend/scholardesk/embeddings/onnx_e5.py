"""In-process multilingual embedder (D-003): multilingual-e5-small via onnxruntime + tokenizers.
Registered as "onnx-e5"; chosen automatically when its files are installed."""

from __future__ import annotations

import os
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import numpy as np

from scholardesk.config import Settings
from scholardesk.embeddings import EMBEDDERS

MODEL_DIR_NAME = "multilingual-e5-small"
MAX_LEN = 512


def model_dir(settings: Settings) -> Path:
    override = os.environ.get("SCHOLARDESK_EMBED_DIR")
    return Path(override) if override else settings.models_dir / "embeddings" / MODEL_DIR_NAME


@EMBEDDERS.register(
    "onnx-e5",
    label="Multilingual search model (e5-small)",
    needs_model=True,
    priority=10,
)
class OnnxE5Embedder:
    model_id = "multilingual-e5-small-onnx"
    dim = 384
    # Grounding guard (D-003). Calibrated on evals/citations with the int8 model: on-topic questions score
    # 0.77-0.87 (median 0.87), off-topic up to 0.80. A keyword-overlap check rescues borderline on-topic ones.
    min_similarity = 0.80

    def __init__(self, directory: Path, threads: int | None = None) -> None:
        import onnxruntime as ort
        from tokenizers import Tokenizer

        self.tok = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tok.enable_truncation(max_length=MAX_LEN)
        self.tok.enable_padding()
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = threads or max(1, min(4, (os.cpu_count() or 2) - 1))
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        self.session = ort.InferenceSession(
            str(directory / "model.onnx"), opts, providers=["CPUExecutionProvider"]
        )
        self.input_names = {i.name for i in self.session.get_inputs()}

    @classmethod
    def available(cls, settings: Settings) -> bool:
        d = model_dir(settings)
        return (d / "model.onnx").is_file() and (d / "tokenizer.json").is_file()

    @classmethod
    def create(cls, settings: Settings) -> OnnxE5Embedder:
        return cls(model_dir(settings))

    def embed(self, texts: Sequence[str], kind: str = "passage") -> list[list[float]]:
        prefix = "query: " if kind == "query" else "passage: "
        order = sorted(
            range(len(texts)), key=lambda i: len(texts[i])
        )  # similar lengths batch together
        out: list[list[float]] = [[] for _ in texts]
        for start in range(0, len(order), 16):
            idx = order[start : start + 16]
            enc = self.tok.encode_batch([prefix + texts[i] for i in idx])
            ids = np.array([e.ids for e in enc], dtype=np.int64)
            mask = np.array([e.attention_mask for e in enc], dtype=np.int64)
            feeds: dict[str, Any] = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.input_names:
                feeds["token_type_ids"] = np.zeros_like(ids)
            hidden = self.session.run(None, feeds)[0]  # (batch, tokens, 384)
            m = mask[..., None].astype(np.float32)
            pooled = (hidden * m).sum(axis=1) / np.clip(m.sum(axis=1), 1e-9, None)
            pooled /= np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-9, None)
            for row, i in zip(pooled, idx, strict=True):
                out[i] = row.astype(float).tolist()
        return out
