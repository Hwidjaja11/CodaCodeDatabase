"""US Letter print sheet of the printable ID cards.

Cards are placed at their true size (3.375 x 2.125 in, the standard CR80 ID card), 3 across by 3 down
(9 per page) on a LANDSCAPE letter page, with small gaps between them and crop marks in the margins.
Page size is exactly 11 x 8.5 in (792 x 612 pt), so printing at "Actual size" gives accurate card dimensions.
The page has no other text, so nothing needs trimming off.
"""
import io
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

PAGE_W, PAGE_H = 11 * inch, 8.5 * inch
CARD_W, CARD_H = 3.375 * inch, 2.125 * inch
COLS, ROWS = 3, 3
GAP_X, GAP_Y = 0.15 * inch, 0.40 * inch          # space between cards
GRID_W = COLS * CARD_W + (COLS - 1) * GAP_X       # 10.425 in
GRID_H = ROWS * CARD_H + (ROWS - 1) * GAP_Y       # 7.175 in
X0 = (PAGE_W - GRID_W) / 2                        # about 0.29 in side margins (inside most printers' safe area)
TOP = PAGE_H - (PAGE_H - GRID_H) / 2              # grid top edge, about 0.66 in from the top
LAYOUT_VERSION = "4"


def build(cards, cut_lines=False):
    """cards: list of (name, png_path). cut_lines=True draws a thin gray outline around each card
    instead of crop marks. Returns the PDF as bytes."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H), invariant=1)
    c.setTitle("CodaCode Studio ID cards - US Letter print sheet")
    c.setAuthor("CodaCode Game Dev Studios")
    per = COLS * ROWS
    pages = max(1, -(-len(cards) // per))
    gap, ln = 0.04 * inch, 0.14 * inch
    for pg in range(pages):
        for k, (name, path) in enumerate(cards[pg * per:(pg + 1) * per]):
            col, row = k % COLS, k // COLS
            x = X0 + col * (CARD_W + GAP_X)
            y = TOP - (row + 1) * CARD_H - row * GAP_Y
            c.drawImage(ImageReader(path), x, y, width=CARD_W, height=CARD_H)
        if cut_lines:
            c.setLineWidth(0.5); c.setStrokeGray(0.55); c.setDash(3, 2)
            for k in range(len(cards[pg * per:(pg + 1) * per])):
                col, row = k % COLS, k // COLS
                c.rect(X0 + col * (CARD_W + GAP_X), TOP - (row + 1) * CARD_H - row * GAP_Y, CARD_W, CARD_H, stroke=1, fill=0)
            c.setDash()
            c.showPage()
            continue
        # crop marks in the outer margins, lined up with every card edge
        c.setLineWidth(0.5); c.setStrokeGray(0.0)
        for i in range(COLS):
            for x in (X0 + i * (CARD_W + GAP_X), X0 + i * (CARD_W + GAP_X) + CARD_W):
                c.line(x, TOP + gap, x, TOP + gap + ln)
                c.line(x, TOP - GRID_H - gap, x, TOP - GRID_H - gap - ln)
        for j in range(ROWS):
            for y in (TOP - j * (CARD_H + GAP_Y), TOP - j * (CARD_H + GAP_Y) - CARD_H):
                c.line(X0 - gap, y, X0 - gap - ln, y)
                c.line(X0 + GRID_W + gap, y, X0 + GRID_W + gap + ln, y)
        c.showPage()
    c.save()
    return buf.getvalue()
