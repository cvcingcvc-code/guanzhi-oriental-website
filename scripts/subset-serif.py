"""Rebuild the public Chinese display subset with fonttools and brotli."""
import re
import sys
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

root = Path(__file__).resolve().parents[1]
font = TTFont(sys.argv[1], fontNumber=2, recalcTimestamp=False)
if font["name"].getDebugName(1) != "Noto Serif CJK SC":
    raise SystemExit("Expected NotoSerifCJK-Regular.ttc with SC at index 2")
sources = ["src/App.tsx", "src/public/PageVisual.tsx", "src/public/page-model.ts",
           "src/public/InquiryDialog.tsx", "src/content/public-content.ts", "src/i18n/ui.ts"]
text = "".join((root / name).read_text(encoding="utf8") for name in sources)
glyphs = set(re.findall(r"[\u3000-\u303f\u4e00-\u9fff\uff01-\uff60]", text))
options = subset.Options()
options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
subsetter = subset.Subsetter(options)
subsetter.populate(text="".join(sorted(glyphs)))
subsetter.subset(font)
font.flavor = "woff2"
font.save(root / "public/fonts/garden-sc.woff2")
