from __future__ import annotations

from scholardesk.system.hardware import (
    Gpu,
    Hardware,
    choose_llama_flags,
    detect_hardware,
    fits_in_memory,
    parse_list_devices,
    recommend_tier,
)

SAMPLE = """ggml_cuda_init: found 1 CUDA devices:
Available devices:
  CUDA0: NVIDIA GeForce RTX 3060 (12288 MiB, 11801 MiB free)
  Vulkan1: AMD Radeon(TM) Graphics (2048 MiB, 2000 MiB free)
  MTL0: Apple M2 (10922 MiB, 10922 MiB free)
  CPU: 12th Gen Intel(R) Core(TM) i5 (16000 MiB)
"""


def hw(**kw) -> Hardware:  # type: ignore[no-untyped-def]
    base = dict(
        os="Linux",
        arch="x86_64",
        cpu_cores=4,
        cpu_threads=8,
        total_ram_gb=8.0,
        free_ram_gb=5.0,
        apple_silicon=False,
        gpus=[],
        best_vram_gb=0.0,
        tier="lite",
    )
    base.update(kw)
    return Hardware(**base)


def test_parse_list_devices() -> None:
    gpus = parse_list_devices(SAMPLE)
    assert [(g.backend, g.vram_mb) for g in gpus] == [
        ("CUDA", 12288),
        ("Vulkan", 2048),
        ("Metal", 10922),
    ]
    assert gpus[0].name == "NVIDIA GeForce RTX 3060" and gpus[0].free_mb == 11801


def test_parse_ignores_garbage() -> None:
    assert parse_list_devices("") == []
    assert parse_list_devices("error: no devices") == []


def test_tiers_follow_product_spec() -> None:
    assert recommend_tier(8, False, 0) == "lite"
    assert recommend_tier(16, False, 0) == "standard"
    assert recommend_tier(32, False, 0) == "pro"
    assert recommend_tier(8, False, 8) == "pro"  # 8 GB VRAM GPU
    assert recommend_tier(16, True, 0) == "standard"  # Apple Silicon 16 GB
    assert recommend_tier(8, True, 0) == "lite"  # 8 GB M1 stays Lite


def test_flags_are_conservative_on_lite_cpu() -> None:
    f = choose_llama_flags(hw(), model_ctx=32768, model_size_gb=1.1)
    assert f.n_gpu_layers == 0 and f.ctx_size == 4096 and f.threads == 3


def test_flags_offload_when_vram_is_enough() -> None:
    h = hw(gpus=[Gpu(backend="CUDA", name="x", vram_mb=12288)], best_vram_gb=12.0, tier="pro")
    assert choose_llama_flags(h, 32768, 5.0).n_gpu_layers == 999
    h2 = hw(gpus=[Gpu(backend="CUDA", name="x", vram_mb=4096)], best_vram_gb=4.0)
    assert 0 < choose_llama_flags(h2, 32768, 9.0).n_gpu_layers < 999


def test_fits_checks_free_not_total_ram() -> None:
    ok, _ = fits_in_memory(hw(total_ram_gb=16, free_ram_gb=1.0), 2.5)
    assert ok is False
    ok, why = fits_in_memory(hw(free_ram_gb=6.0), 2.5)
    assert ok and "free RAM" in why


def test_detect_hardware_on_this_machine() -> None:
    h = detect_hardware(None)
    assert h.total_ram_gb > 0 and h.cpu_cores >= 1 and h.tier in {"lite", "standard", "pro"}
