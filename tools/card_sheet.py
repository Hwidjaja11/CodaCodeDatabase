"""US Letter print sheet of the printable ID cards.

Cards are placed at their true size (3.375 x 2.125 in, the standard CR80 ID card), 3 across by 3 down
(9 per page) on a LANDSCAPE letter page, with crop marks, a 1-inch check line and a reminder to print at 100%.
Page size is exactly 11 x 8.5 in (792 x 612 pt), so printing at "Actual size" gives accurate card dimensions.
"""
import io
from reportlab.lib.units import inch
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

PAGE_W, PAGE_H = 11 * inch, 8.5 * inch
CARD_W, CARD_H = 3.375 * inch, 2.125 * inch
COLS, ROWS = 3, 3
GRID_W, GRID_H = COLS * CARD_W, ROWS * CARD_H
X0 = (PAGE_W - GRID_W) / 2          # 0.4375 in side margins
TOP = PAGE_H - (PAGE_H - GRID_H) / 2   # grid top edge: 1.0625 in from the top of the page
LAYOUT_VERSION = "2"


def build(cards):
    """cards: list of (name, png_path). Returns the PDF as bytes."""
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H), invariant=1)
    c.setTitle("CodaCode Studio ID cards - US Letter print sheet")
    c.setAuthor("CodaCode Game Dev Studios")
    per = COLS * ROWS
    pages = max(1, -(-len(cards) // per))
    for pg in range(pages):
        chunk = cards[pg * per:(pg + 1) * per]
        for k, (name, path) in enumerate(chunk):
            col, row = k % COLS, k // COLS
            x = X0 + col * CARD_W
            y = TOP - (row + 1) * CARD_H
            c.drawImage(ImageReader(path), x, y, width=CARD_W, height=CARD_H)
        # crop marks: lines through every grid edge, drawn only in the margins
        c.setLineWidth(0.5); c.setStrokeGray(0.0)
        gap, ln = 0.04 * inch, 0.14 * inch
        for i in range(COLS + 1):
            x = X0 + i * CARD_W
            c.line(x, TOP + gap, x, TOP + gap + ln)
            c.line(x, TOP - GRID_H - gap, x, TOP - GRID_H - gap - ln)
        for j in range(ROWS + 1):
            y = TOP - j * CARD_H
            c.line(X0 - gap, y, X0 - gap - ln, y)
            c.line(X0 + GRID_W + gap, y, X0 + GRID_W + gap + ln, y)
        # header and print instructions
        c.setFillGray(0.1)
        c.setFont("Times-Bold", 13)
        c.drawString(X0, PAGE_H - 0.42 * inch, "CodaCode Studio ID cards")
        c.setFont("Times-Roman", 9.5)
        c.drawString(X0, PAGE_H - 0.58 * inch, "US Letter, landscape (11 x 8.5 in). Print at 100% / Actual size. Turn OFF \"Fit to page\" and \"Scale to fit\".")
        c.drawString(X0, PAGE_H - 0.73 * inch, "Each card is 3.375 x 2.125 in (85.6 x 54 mm), the standard ID card size. Cut along the crop marks.")
        # 1 inch check line + page number
        c.setFont("Times-Roman", 8.5)
        yb = 0.5 * inch
        c.setLineWidth(0.75)
        c.line(X0, yb, X0 + inch, yb)
        c.line(X0, yb - 0.05 * inch, X0, yb + 0.05 * inch)
        c.line(X0 + inch, yb - 0.05 * inch, X0 + inch, yb + 0.05 * inch)
        c.drawString(X0 + 1.15 * inch, yb - 0.03 * inch, "This line should measure exactly 1 inch (2.54 cm). If it doesn't, check your print scale.")
        c.drawRightString(X0 + GRID_W, 0.3 * inch, f"Page {pg + 1} of {pages}")
        c.showPage()
    c.save()
    return buf.getvalue()
