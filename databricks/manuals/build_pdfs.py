"""Render the fictional equipment manuals in content.py to PDF (tables, diagrams, headers and footers).

Synthetic demo data — fictional utility. Not an EY or Eversource system.

    python databricks/manuals/build_pdfs.py        # needs reportlab; writes databricks/manuals/pdf/*.pdf

The PDFs are committed, so the Databricks job only uploads them to the docs Volume and parses them with
ai_parse_document. Rebuild them only when content.py changes.
"""
from __future__ import annotations

import pathlib
import sys

from reportlab.graphics.shapes import Circle, Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import LETTER
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (KeepTogether, ListFlowable, ListItem, PageBreak, Paragraph, SimpleDocTemplate,
                                Spacer, Table, TableStyle)

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from content import DISCLAIMER, MANUALS, MANUFACTURER  # noqa: E402

OUT = pathlib.Path(__file__).parent / "pdf"
SS = getSampleStyleSheet()
H_TITLE = ParagraphStyle("t", parent=SS["Title"], fontSize=20, leading=24)
H_SUB = ParagraphStyle("s", parent=SS["Heading2"], alignment=1, textColor=colors.HexColor("#334155"))
H_SEC = ParagraphStyle("h", parent=SS["Heading2"], fontSize=13, spaceBefore=10, spaceAfter=4)
BODY = ParagraphStyle("b", parent=SS["BodyText"], fontSize=9.5, leading=12.5)
CELL = ParagraphStyle("c", parent=BODY, fontSize=8.5, leading=10.5)
CAP = ParagraphStyle("cap", parent=BODY, fontSize=8.5, textColor=colors.HexColor("#475569"), spaceBefore=3)


# ---------------------------------------------------------------- figures (vector drawings)
def _box(d, x, y, w, h, label, fill="#e2e8f0", size=7):
    d.add(Rect(x, y, w, h, fillColor=colors.HexColor(fill), strokeColor=colors.HexColor("#334155")))
    d.add(String(x + w / 2, y + h / 2 - 3, label, fontSize=size, textAnchor="middle"))


def fig_r27_panel() -> Drawing:
    d = Drawing(420, 210)
    d.add(Rect(10, 10, 400, 190, fillColor=colors.HexColor("#f8fafc"), strokeColor=colors.black))
    d.add(String(210, 185, "MRC-4 RECLOSER CONTROL", fontSize=10, textAnchor="middle"))
    leds = [("CONTROL OK", "#16a34a"), ("AC POWER", "#16a34a"), ("BATTERY ALARM", "#f59e0b"),
            ("RECLOSER CLOSED", "#dc2626"), ("RECLOSER OPEN", "#16a34a"), ("LOCKOUT", "#dc2626"),
            ("HOT LINE TAG", "#f59e0b"), ("COMM", "#16a34a")]
    for i, (name, c) in enumerate(leds):
        x, y = 30 + (i % 4) * 95, 150 - (i // 4) * 28
        d.add(Circle(x, y, 5, fillColor=colors.HexColor(c)))
        d.add(String(x + 9, y - 3, name, fontSize=6.5))
    _box(d, 30, 40, 150, 50, "LCD DISPLAY  MENU > EVENTS", "#cbd5e1")
    _box(d, 200, 62, 60, 26, "TRIP", "#fecaca")
    _box(d, 270, 62, 60, 26, "CLOSE", "#bbf7d0")
    _box(d, 200, 30, 60, 26, "NON-RECLOSE", "#fde68a", 6)
    _box(d, 270, 30, 60, 26, "HOT LINE TAG", "#fde68a", 6)
    _box(d, 345, 30, 50, 58, "USB / RS-232", "#e2e8f0", 6)
    return d


def fig_pt50_wiring() -> Drawing:
    d = Drawing(420, 200)
    d.add(Rect(130, 40, 160, 120, fillColor=colors.HexColor("#f1f5f9"), strokeColor=colors.black))
    d.add(String(210, 145, "MRA-PT50 tank", fontSize=8, textAnchor="middle"))
    d.add(Line(30, 175, 160, 175)); d.add(String(30, 180, "Primary 7,200 V", fontSize=7))
    d.add(Line(160, 175, 160, 160)); _box(d, 145, 150, 30, 14, "H1")
    _box(d, 245, 150, 30, 14, "H2"); d.add(Line(275, 157, 330, 157)); d.add(String(332, 154, "Neutral / tank", fontSize=7))
    for i, (lab, v) in enumerate([("X1", "120 V"), ("X2", "N"), ("X3", "120 V")]):
        x = 160 + i * 45
        _box(d, x, 40, 30, 14, lab)
        d.add(Line(x + 15, 40, x + 15, 15)); d.add(String(x + 15, 5, v, fontSize=7, textAnchor="middle"))
    d.add(String(210, 95, "Tap changer A-E (de-energized only)", fontSize=7, textAnchor="middle"))
    d.add(String(330, 25, "X1-X3 = 240 V", fontSize=7))
    return d


def fig_pm75_cabinet() -> Drawing:
    d = Drawing(420, 200)
    d.add(Rect(10, 10, 195, 180, fillColor=colors.HexColor("#ecfdf5"), strokeColor=colors.black))
    d.add(Rect(215, 10, 195, 180, fillColor=colors.HexColor("#eff6ff"), strokeColor=colors.black))
    d.add(String(107, 175, "PRIMARY (dead-front)", fontSize=8, textAnchor="middle"))
    d.add(String(312, 175, "SECONDARY", fontSize=8, textAnchor="middle"))
    for i, p in enumerate(["H1A", "H1B", "H2A", "H2B", "H3A", "H3B"]):
        _box(d, 20 + (i % 2) * 45, 135 - (i // 2) * 30, 38, 20, p)
    _box(d, 120, 120, 70, 35, "Bay-O-Net fuses")
    _box(d, 120, 70, 70, 35, "Parking stands")
    _box(d, 20, 25, 80, 22, "Liquid level gauge")
    for i, x in enumerate(["X0", "X1", "X2", "X3"]):
        _box(d, 230 + i * 44, 120, 36, 24, x)
    _box(d, 230, 40, 160, 30, "Secondary neutral and ground pad")
    return d


def fig_cbc12_block() -> Drawing:
    d = Drawing(420, 160)
    blocks = [(10, "CPT 120 VAC"), (110, "Voltage / kvar sensing"), (210, "Control logic (mode)"),
              (310, "Switch drivers")]
    for x, lab in blocks:
        _box(d, x, 90, 90, 36, lab, "#ede9fe", 6.5)
    for x in (100, 200, 300):
        d.add(Line(x, 108, x + 10, 108))
    _box(d, 110, 25, 90, 36, "Neutral current CT", "#fde68a", 6.5)
    d.add(Line(155, 61, 230, 90))
    _box(d, 310, 25, 90, 36, "Capacitor switches", "#fecaca", 6.5)
    d.add(Line(355, 90, 355, 61))
    _box(d, 210, 25, 90, 36, "DNP3 radio", "#bae6fd", 6.5)
    d.add(Line(255, 61, 255, 90))
    return d


FIGURES = {"r27_panel": fig_r27_panel, "pt50_wiring": fig_pt50_wiring, "pm75_cabinet": fig_pm75_cabinet,
           "cbc12_block": fig_cbc12_block}


# ---------------------------------------------------------------- document
def _table(spec: dict) -> list:
    data = [[Paragraph(f"<b>{h}</b>", CELL) for h in spec["header"]]]
    data += [[Paragraph(str(c), CELL) for c in row] for row in spec["rows"]]
    t = Table(data, repeatRows=1, hAlign="LEFT")
    t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#94a3b8")),
                           ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#e2e8f0")),
                           ("VALIGN", (0, 0), (-1, -1), "TOP")]))
    return [KeepTogether([Paragraph(spec["caption"], CAP), t]), Spacer(1, 6)]


def build(manual: dict, out_dir: pathlib.Path = OUT) -> pathlib.Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{manual['manual_id']}.pdf"

    def decorate(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(colors.HexColor("#475569"))
        canvas.drawString(0.75 * inch, 10.6 * inch, f"{MANUFACTURER} - {manual['model']} - {manual['revision']}")
        canvas.drawString(0.75 * inch, 0.5 * inch, DISCLAIMER[:118])
        canvas.drawRightString(7.75 * inch, 0.5 * inch, f"Page {doc.page}")
        canvas.restoreState()

    story = [Spacer(1, 1.2 * inch), Paragraph(manual["title"], H_TITLE), Paragraph(manual["subtitle"], H_SUB),
             Spacer(1, 0.3 * inch), Paragraph(f"{MANUFACTURER}<br/>{manual['revision']}", H_SUB),
             Spacer(1, 0.4 * inch), Paragraph(DISCLAIMER, BODY), PageBreak()]
    for sec in manual["sections"]:
        story.append(Paragraph(f"{sec['num']} {sec['title']}", H_SEC))
        for kind, val in sec["blocks"]:
            if kind == "p":
                story.append(Paragraph(val, BODY))
                story.append(Spacer(1, 4))
            elif kind == "bullets":
                story.append(ListFlowable([ListItem(Paragraph(b, BODY)) for b in val], bulletType="bullet",
                                          leftIndent=12))
                story.append(Spacer(1, 4))
            elif kind == "table":
                story += _table(val)
            elif kind == "figure":
                story.append(KeepTogether([FIGURES[val["kind"]](), Paragraph(val["caption"], CAP)]))
                story.append(Spacer(1, 6))
    doc = SimpleDocTemplate(str(path), pagesize=LETTER, title=manual["title"], author=MANUFACTURER,
                            subject="Fictional demo manual - synthetic content",
                            leftMargin=0.75 * inch, rightMargin=0.75 * inch, topMargin=0.8 * inch,
                            bottomMargin=0.8 * inch)
    doc.build(story, onFirstPage=decorate, onLaterPages=decorate)
    return path


if __name__ == "__main__":
    for m in MANUALS:
        print(build(m))
