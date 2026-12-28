#!/usr/bin/env python3
"""Apply MontyPatch to the rounded caps in JetBrainsMono Nerd Font Mono Regular."""

import hashlib
import tarfile
from io import BytesIO
from pathlib import Path
from urllib.request import urlopen

from fontTools.ttLib import TTFont, TTLibError


NerdFontsVersion = "3.5.1"
ArchiveUrl = (
    "https://github.com/ryanoasis/nerd-fonts/releases/download/"
    f"v{NerdFontsVersion}/JetBrainsMono.tar.xz"
)
ArchiveSha256 = "04d5e8f903693f9dd13e16f867e994834e681eb3c72c0d337a770dcda09010cf"
DownloadTimeoutSeconds = 60
SourceFamily = "JetBrainsMono Nerd Font Mono"
SourceFace = SourceFamily.replace(" ", "") + "-Regular.ttf"
RoundedCaps = (0xE0B4, 0xE0B6)
Family = f"{SourceFamily} MontyPatch"
PostScriptName = Family.replace(" ", "") + "-Regular"
Output = Path(f"{PostScriptName}.ttf")
DefaultCapHeight = 0.99


def download_face() -> bytes:
    with urlopen(ArchiveUrl, timeout=DownloadTimeoutSeconds) as response:
        archive = response.read()
    if hashlib.sha256(archive).hexdigest() != ArchiveSha256:
        raise ValueError(f"SHA-256 mismatch for {ArchiveUrl}")

    with tarfile.open(fileobj=BytesIO(archive), mode="r:xz") as fonts:
        for member in fonts:
            if member.isfile() and Path(member.name).name == SourceFace:
                with fonts.extractfile(member) as face:
                    return face.read()
    raise ValueError(f"{SourceFace} not found in {ArchiveUrl}")


def cap_bounds(font: TTFont) -> tuple[int, int]:
    metrics = font["hhea"]
    line_height = metrics.ascent - metrics.descent
    cap_height = round(line_height * DefaultCapHeight)
    bottom = metrics.descent + (line_height - cap_height) // 2
    return bottom, bottom + cap_height


def fit_caps(font: TTFont, bounds: tuple[int, int]) -> None:
    bottom, top = bounds
    outlines = font["glyf"]
    mapping = font.getBestCmap()
    for codepoint in RoundedCaps:
        if not mapping or codepoint not in mapping:
            raise ValueError(f"Missing rounded cap U+{codepoint:04X}")
        glyph = outlines[mapping[codepoint]]
        if glyph.numberOfContours <= 0:
            raise ValueError(f"Expected a simple, nonempty outline for U+{codepoint:04X}")

        source_bottom, source_top = glyph.coordinates.calcIntBounds()[1::2]
        if source_top <= source_bottom:
            raise ValueError(f"Zero-height outline for U+{codepoint:04X} at {source_bottom}")

        # Preserve the horizontal overlap that hides seams. Fit the actual outline rather
        # than undoing a nominal percentage: the upstream patcher rounds to font units.
        scale = (top - bottom) / (source_top - source_bottom)
        for index, (horizontal, vertical) in enumerate(glyph.coordinates):
            height = round((vertical - source_bottom) * scale)
            glyph.coordinates[index] = horizontal, bottom + height
        glyph.recalcBounds(outlines)


def rename_face(font: TTFont) -> None:
    # Update every platform and language, retaining copyright, license and style records.
    names = {
        1: Family,  # Family
        3: f"{PostScriptName};Nerd Fonts {NerdFontsVersion}",  # Unique identifier
        4: f"{Family} Regular",  # Full name
        6: PostScriptName,
        16: Family,  # Typographic family
        18: f"{Family} Regular",  # Compatible full name
        21: Family,  # Weight/width/slope family
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID]


def verify(original: TTFont, patched: TTFont, expected_bounds: tuple[int, int]) -> None:
    for tag in ("hhea", "hmtx", "OS/2"):
        if original.getTableData(tag) != patched.getTableData(tag):
            raise ValueError(f"Unexpected change to {tag} metrics")
    if patched["name"].getBestFamilyName() != Family:
        raise ValueError(f"Expected font family {Family}")

    mapping = patched.getBestCmap()
    if mapping != original.getBestCmap() or patched.getGlyphOrder() != original.getGlyphOrder():
        raise ValueError("Glyph order or character mapping changed")

    caps = {mapping[codepoint] for codepoint in RoundedCaps}
    before, after = original["glyf"], patched["glyf"]
    for name in caps:
        original_points = before[name].coordinates
        points = after[name].coordinates
        actual_bounds = points.calcIntBounds()[1::2]
        if actual_bounds != expected_bounds:
            original_bounds = original_points.calcIntBounds()[1::2]
            raise ValueError(
                f"{name} has incorrect vertical bounds: original {original_bounds}, "
                f"expected {expected_bounds}, got {actual_bounds}"
            )
        original_horizontal = [point[0] for point in original_points]
        if [point[0] for point in points] != original_horizontal:
            raise ValueError(f"Horizontal coordinates changed for {name}")

    # Untouched glyphs are still packed, so compare them without decoding every outline.
    for name, glyph in before.glyphs.items():
        if name not in caps and glyph != after.glyphs[name]:
            raise ValueError(f"Unexpected change to glyph {name}")


def main() -> None:
    source = download_face()
    result = BytesIO()
    # Only the two edited glyphs need new bounds. Keep the upstream timestamp and metrics.
    with TTFont(BytesIO(source), recalcBBoxes=False, recalcTimestamp=False) as font:
        bounds = cap_bounds(font)
        fit_caps(font, bounds)
        rename_face(font)
        font.save(result)

    with TTFont(BytesIO(source)) as original, TTFont(BytesIO(result.getvalue())) as patched:
        verify(original, patched, bounds)

    with Output.open("xb") as target:
        target.write(result.getbuffer())
    print(f'Install {Output}, then set family = "{Family}" under [font.normal] in Alacritty.')


if __name__ == "__main__":
    try:
        main()
    except (OSError, tarfile.TarError, TTLibError, ValueError) as error:
        raise SystemExit(f"Cannot build font: {error}") from error
