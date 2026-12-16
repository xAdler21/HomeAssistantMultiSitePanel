"""Lädt den Rust-Kern `multisite_core` (Automaton, Energie, Standorte).

Im Release liegt er vorkompiliert unter native/<plattform>/, in der Entwicklung ist er per
maturin in die Python-Umgebung installiert.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
import platform
import sys
from types import ModuleType

NATIVE_DIR = Path(__file__).parent / "native"


def platform_dir() -> str:
    """Ordnername für diese Plattform, z. B. musllinux_aarch64 (HA OS auf ARM)."""
    libc = "manylinux" if platform.libc_ver()[0] == "glibc" else "musllinux"
    return f"{libc}_{platform.machine().lower()}"


def load_core() -> ModuleType:
    """Blockierend (Datei-Import): im Import-Executor aufrufen."""
    try:
        import multisite_core  # noqa: PLC0415

        return multisite_core
    except ImportError:
        pass
    path = NATIVE_DIR / platform_dir() / "multisite_core.abi3.so"
    spec = importlib.util.spec_from_file_location("multisite_core", path)
    if spec is None or spec.loader is None or not path.is_file():
        raise ImportError(f"Kein Rust-Kern für {platform_dir()} ({path})")
    module = importlib.util.module_from_spec(spec)
    sys.modules["multisite_core"] = module
    spec.loader.exec_module(module)
    return module
