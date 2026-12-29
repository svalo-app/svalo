"""Makes lcaron-500, -600 and -700.woff2: the letters l and d with caron from Barlow Semi Condensed, l set closer to the next one, d with its caron closer to itself.

In the whole typeface pairs of letters are drawn closer together. The files for the web come in parts, a pair across two
parts is lost: "Voľné" fell into two words, and "Teď ne" became one. Needs fontTools and brotli: python3 assets/fonts/lcaron.py
Barlow is under the SIL Open Font License 1.1, and so are these three files.
"""

from pathlib import Path

from fontTools import subset
from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

HERE = Path(__file__).parent
FROM = HERE.parent.parent / "node_modules/@fontsource/barlow-semi-condensed/files"
L, D = 0x13E, 0x10F
ROOM = 15  # between the caron of l and a tall letter after it, in thousandths of the size
NEARER = 45  # the caron of d moves so much towards its letter
MORE = 30  # added after d, whose caron reaches over the space

for weight in (500, 600, 700):
    font = TTFont(FROM / f"barlow-semi-condensed-latin-ext-{weight}-normal.woff2", recalcTimestamp=False)
    letters = font.getBestCmap()
    name = letters[L]
    pen = BoundsPen(font.getGlyphSet())
    font.getGlyphSet()[name].draw(pen)
    left = font["hmtx"][name][1]
    font["hmtx"][name] = (round(pen.bounds[2]) - left + ROOM, left)
    font["glyf"][letters[D]].components[1].x -= NEARER
    width, side = font["hmtx"][letters[D]]
    font["hmtx"][letters[D]] = (width + MORE, side)
    only = subset.Subsetter(subset.Options(layout_features=[], hinting=False))
    only.populate(unicodes=[L, D])
    only.subset(font)
    font.flavor = "woff2"
    font.save(HERE / f"lcaron-{weight}.woff2")
