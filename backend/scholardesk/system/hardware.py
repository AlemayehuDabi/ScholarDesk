"""Hardware detection in Python (D-005): psutil for RAM/cores, platform for Apple Silicon,
`llama-server --list-devices` for GPUs (what llama.cpp can actually use)."""

from __future__ import annotations

import platform
import re
import subprocess
from dataclasses import dataclass, field
from typing import Literal

import psutil
from pydantic import BaseModel

Tier = Literal["lite", "standard", "pro"]
TIER_ORDER: dict[str, int] = {"lite": 0, "standard": 1, "pro": 2}


class Gpu(BaseModel):
    backend: str  # CUDA | Vulkan | Metal | ROCm ...
    name: str
    vram_mb: int
    free_mb: int | None = None


class Hardware(BaseModel):
    os: str
    arch: str
    cpu_cores: int
    cpu_threads: int
    total_ram_gb: float
    free_ram_gb: float
    apple_silicon: bool
    gpus: list[Gpu] = []
    best_vram_gb: float = 0.0
    tier: Tier = "lite"


# e.g. "  CUDA0: NVIDIA GeForce RTX 3060 (12288 MiB, 11801 MiB free)"
_DEVICE = re.compile(
    r"^\s*(?P<backend>[A-Za-z]+?)(?P<idx>\d+):\s*(?P<name>.+?)\s*\((?P<total>\d+)\s*MiB(?:,\s*(?P<free>\d+)\s*MiB free)?\)\s*$"
)
_BACKENDS = {
    "MTL": "Metal",
    "CUDA": "CUDA",
    "Vulkan": "Vulkan",
    "ROCm": "ROCm",
    "HIP": "ROCm",
    "SYCL": "SYCL",
}


def parse_list_devices(output: str) -> list[Gpu]:
    gpus: list[Gpu] = []
    for line in output.splitlines():
        m = _DEVICE.match(line)
        if not m:
            continue
        backend = _BACKENDS.get(m["backend"], m["backend"])
        if backend.upper() == "CPU":
            continue
        gpus.append(
            Gpu(
                backend=backend,
                name=m["name"].strip(),
                vram_mb=int(m["total"]),
                free_mb=int(m["free"]) if m["free"] else None,
            )
        )
    return gpus


def recommend_tier(total_ram_gb: float, apple_silicon: bool, best_vram_gb: float) -> Tier:
    """PRODUCT.md §8: Pro = 32 GB+ RAM or GPU with 8 GB+ VRAM; Standard = 16 GB or Apple Silicon
    with enough unified memory; otherwise Lite."""
    if total_ram_gb >= 30 or best_vram_gb >= 7.5:
        return "pro"
    if total_ram_gb >= 15 or (apple_silicon and total_ram_gb >= 12):
        return "standard"
    return "lite"


def query_gpus(llama_server: str | None, timeout: float = 15.0) -> list[Gpu]:
    if not llama_server:
        return []
    try:
        proc = subprocess.run(
            [llama_server, "--list-devices"],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    return parse_list_devices(proc.stdout + "\n" + proc.stderr)


def detect_hardware(llama_server: str | None = None) -> Hardware:
    vm = psutil.virtual_memory()
    machine = platform.machine().lower()
    apple = platform.system() == "Darwin" and machine in {"arm64", "aarch64"}
    gpus = query_gpus(llama_server)
    # Apple Silicon reports unified memory as "VRAM"; don't double count it as a discrete GPU.
    discrete = [g for g in gpus if not (apple and g.backend == "Metal")]
    best_vram = max((g.vram_mb for g in discrete), default=0) / 1024
    total = round(vm.total / 1024**3, 1)
    return Hardware(
        os=platform.system(),
        arch=machine,
        cpu_cores=psutil.cpu_count(logical=False) or psutil.cpu_count() or 1,
        cpu_threads=psutil.cpu_count() or 1,
        total_ram_gb=total,
        free_ram_gb=round(vm.available / 1024**3, 1),
        apple_silicon=apple,
        gpus=gpus,
        best_vram_gb=round(best_vram, 1),
        tier=recommend_tier(total, apple, best_vram),
    )


@dataclass
class LlamaFlags:
    n_gpu_layers: int = 0
    ctx_size: int = 4096
    threads: int = 4
    extra: list[str] = field(default_factory=list)


def choose_llama_flags(hw: Hardware, model_ctx: int, model_size_gb: float) -> LlamaFlags:
    """Pick -ngl / -c / -t from hardware. Conservative on small machines (D-004: old hardware)."""
    threads = max(1, hw.cpu_cores - 1) if hw.cpu_cores > 2 else hw.cpu_cores
    # Context: 4k on Lite, 8k on Standard, up to the model's limit on Pro.
    ctx = {"lite": 4096, "standard": 8192, "pro": 16384}[hw.tier]
    ctx = min(ctx, model_ctx) if model_ctx else ctx
    ngl = 0
    if hw.apple_silicon or hw.gpus and hw.best_vram_gb > model_size_gb + 1.0:
        ngl = 999
    elif hw.gpus and hw.best_vram_gb > 2.0:
        # partial offload proportional to what fits
        ngl = max(0, int(32 * (hw.best_vram_gb - 1.0) / max(model_size_gb, 0.1)))
    return LlamaFlags(n_gpu_layers=ngl, ctx_size=ctx, threads=threads)


def fits_in_memory(hw: Hardware, model_size_gb: float, ctx_size: int = 4096) -> tuple[bool, str]:
    """Check *free* RAM (not total) before loading a model: old Windows laptops are rarely idle."""
    need = model_size_gb * 1.15 + 0.4 + ctx_size / 8192 * 0.5
    if hw.gpus and hw.best_vram_gb > model_size_gb + 1.0:
        return True, "fits in GPU memory"
    if hw.free_ram_gb >= need:
        return True, "fits in free RAM"
    return False, f"needs about {need:.1f} GB free RAM but only {hw.free_ram_gb:.1f} GB is free"
