#!/usr/bin/env python3
"""Verify the gomobile Xray AAR payload and Android 16 KB ELF load alignment."""

from __future__ import annotations

import io
import struct
import sys
import zipfile
from pathlib import Path

PAGE_SIZE = 16 * 1024
EXPECTED_ABIS = {"arm64-v8a", "x86_64"}
BRIDGE_CLASS = "com/vlesshub/xray/xraybridge/Xraybridge.class"


def verify_elf(payload: bytes, label: str) -> None:
    if payload[:4] != bytes((0x7F, 0x45, 0x4C, 0x46)):
        raise ValueError(f"{label}: invalid ELF magic")
    if len(payload) < 64 or payload[4] != 2 or payload[5] != 1:
        raise ValueError(f"{label}: expected a 64-bit little-endian ELF file")

    phoff = struct.unpack_from("<Q", payload, 32)[0]
    phentsize, phnum = struct.unpack_from("<HH", payload, 54)
    if phentsize < 56 or phnum == 0:
        raise ValueError(f"{label}: invalid ELF program-header table")
    if phoff + phentsize * phnum > len(payload):
        raise ValueError(f"{label}: truncated ELF program-header table")

    load_count = 0
    for index in range(phnum):
        offset = phoff + index * phentsize
        fields = struct.unpack_from("<IIQQQQQQ", payload, offset)
        p_type, p_offset, p_vaddr, p_align = fields[0], fields[2], fields[3], fields[7]
        if p_type != 1:  # PT_LOAD
            continue
        load_count += 1
        if p_align < PAGE_SIZE:
            raise ValueError(
                f"{label}: PT_LOAD #{index} alignment is {p_align:#x}, expected >= {PAGE_SIZE:#x}"
            )
        if (p_offset - p_vaddr) % PAGE_SIZE != 0:
            raise ValueError(
                f"{label}: PT_LOAD #{index} offset/address are not congruent on 16 KB boundary"
            )

    if load_count == 0:
        raise ValueError(f"{label}: no PT_LOAD segments found")
    print(f"OK {label}: {load_count} PT_LOAD segments aligned to 16 KB")


def main() -> int:
    if len(sys.argv) != 2:
        print("Usage: verify_xray_aar.py path/to/xraybridge.aar", file=sys.stderr)
        return 2

    aar_path = Path(sys.argv[1])
    if not aar_path.is_file() or aar_path.stat().st_size == 0:
        raise ValueError(f"AAR is missing or empty: {aar_path}")

    with zipfile.ZipFile(aar_path) as aar:
        names = set(aar.namelist())
        if "classes.jar" not in names:
            raise ValueError("AAR does not contain classes.jar")
        with zipfile.ZipFile(io.BytesIO(aar.read("classes.jar"))) as classes:
            if BRIDGE_CLASS not in set(classes.namelist()):
                raise ValueError(f"AAR is missing {BRIDGE_CLASS}")

        native_entries = sorted(
            name for name in names if name.startswith("jni/") and name.endswith(".so")
        )
        abis = {name.split("/")[1] for name in native_entries if len(name.split("/")) >= 3}
        if abis != EXPECTED_ABIS:
            raise ValueError(f"Unexpected native ABI set: {sorted(abis)}")
        for name in native_entries:
            if name.rsplit("/", 1)[-1] != "libgojni.so":
                raise ValueError(f"Unexpected native library in AAR: {name}")
            verify_elf(aar.read(name), name)

    print(f"OK {aar_path}: Xray bridge class and native payload verified")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, zipfile.BadZipFile, struct.error) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        raise SystemExit(1)
