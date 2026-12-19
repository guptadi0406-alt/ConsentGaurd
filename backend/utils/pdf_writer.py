"""Minimal pure-Python PDF 1.4 generator (stdlib only, no third-party dependencies)."""
from __future__ import annotations

import textwrap
from typing import List, Tuple


def _escape_pdf_text(text: str) -> str:
    # Convert non-latin1 safely and escape PDF literal string delimiters
    safe = text.encode("latin-1", errors="replace").decode("latin-1")
    return safe.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


class SimplePDFBuilder:
    """Builds clean multi-page US Letter PDF documents using Helvetica and Courier."""

    PAGE_W = 612
    PAGE_H = 792
    MARGIN_X = 48
    TOP_Y = 744
    BOTTOM_Y = 54

    def __init__(self) -> None:
        self._pages: List[List[str]] = [[]]
        self._y = self.TOP_Y

    def _cur(self) -> List[str]:
        return self._pages[-1]

    def _ensure_space(self, needed: float) -> None:
        if self._y - needed < self.BOTTOM_Y:
            self._pages.append([])
            self._y = self.TOP_Y

    def draw_rule(self, *, gap_before: float = 4, gap_after: float = 10, gray: float = 0.8) -> None:
        self._y -= gap_before
        self._ensure_space(8)
        self._cur().append(
            f"q {gray:.2f} G 0.6 w {self.MARGIN_X} {self._y:.1f} m {self.PAGE_W - self.MARGIN_X} {self._y:.1f} l S Q"
        )
        self._y -= gap_after

    def add_line(
        self,
        text: str,
        *,
        font: str = "F1",
        size: int = 10,
        leading: float | None = None,
        color_rgb: Tuple[float, float, float] = (0.12, 0.14, 0.13),
        wrap_chars: int | None = None,
        indent: float = 0,
    ) -> None:
        lead = leading if leading is not None else size * 1.42
        max_chars = wrap_chars if wrap_chars is not None else max(40, int((self.PAGE_W - 2 * self.MARGIN_X - indent) / (size * 0.52)))
        lines = textwrap.wrap(text, width=max_chars) or [""]
        r, g, b = color_rgb
        for ln in lines:
            self._ensure_space(lead)
            escaped = _escape_pdf_text(ln)
            x = self.MARGIN_X + indent
            self._cur().append(
                f"BT /{font} {size} Tf {r:.3f} {g:.3f} {b:.3f} rg 1 0 0 1 {x:.1f} {self._y:.1f} Tm ({escaped}) Tj ET"
            )
            self._y -= lead

    def add_spacer(self, pts: float = 8) -> None:
        self._y -= pts

    def add_kv(self, key: str, value: str, *, size: int = 9) -> None:
        self._ensure_space(size * 1.6)
        ek = _escape_pdf_text(key)
        ev = _escape_pdf_text(value[:96])
        self._cur().append(
            f"BT /F2 {size} Tf 0.32 0.35 0.33 rg 1 0 0 1 {self.MARGIN_X} {self._y:.1f} Tm ({ek}) Tj ET"
        )
        self._cur().append(
            f"BT /F3 {size} Tf 0.10 0.12 0.11 rg 1 0 0 1 {self.MARGIN_X + 160} {self._y:.1f} Tm ({ev}) Tj ET"
        )
        self._y -= size * 1.6

    def build(self) -> bytes:
        objects: List[bytes] = []

        def add_obj(body: bytes) -> int:
            objects.append(body)
            return len(objects)

        f1 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        f2 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")
        f3 = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>")

        pages_id_placeholder = add_obj(b"")  # filled after page objects created
        page_ids: List[int] = []

        total_pages = len(self._pages)
        for idx, cmds in enumerate(self._pages, 1):
            footer = (
                f"BT /F1 8 Tf 0.48 0.50 0.48 rg 1 0 0 1 {self.MARGIN_X} 28 Tm "
                f"(ConsentGuard Operational Certificate - Guidance Only - Page {idx} of {total_pages}) Tj ET"
            )
            stream_bytes = ("\n".join(cmds + [footer])).encode("latin-1", errors="replace")
            content_id = add_obj(
                f"<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii")
                + stream_bytes
                + b"\nendstream"
            )
            page_id = add_obj(
                (
                    f"<< /Type /Page /Parent {pages_id_placeholder} 0 R "
                    f"/MediaBox [0 0 {self.PAGE_W} {self.PAGE_H}] "
                    f"/Resources << /Font << /F1 {f1} 0 R /F2 {f2} 0 R /F3 {f3} 0 R >> >> "
                    f"/Contents {content_id} 0 R >>"
                ).encode("ascii")
            )
            page_ids.append(page_id)

        kids = " ".join(f"{pid} 0 R" for pid in page_ids)
        objects[pages_id_placeholder - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode("ascii")
        catalog_id = add_obj(f"<< /Type /Catalog /Pages {pages_id_placeholder} 0 R >>".encode("ascii"))

        out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        offsets: List[int] = [0]
        for idx, obj in enumerate(objects, 1):
            offsets.append(len(out))
            out.extend(f"{idx} 0 obj\n".encode("ascii"))
            out.extend(obj)
            out.extend(b"\nendobj\n")

        xref_offset = len(out)
        out.extend(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
        out.extend(b"0000000000 65535 f \n")
        for off in offsets[1:]:
            out.extend(f"{off:010d} 00000 n \n".encode("ascii"))

        out.extend(
            (
                f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\n"
                f"startxref\n{xref_offset}\n%%EOF\n"
            ).encode("ascii")
        )
        return bytes(out)
