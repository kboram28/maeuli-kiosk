# -*- coding: utf-8 -*-
from pptx import Presentation
prs = Presentation(r"C:\projects\명세서\260929_화면설계서.pptx")
# changelog table shape
slide = prs.slides[1]
for shape in slide.shapes:
    if shape.has_table:
        t = shape.table
        print("table", len(t.rows), len(t.columns))
        last = t.rows[len(t.rows)-1]
        print("last cells", [c.text[:40].replace("\n"," ") for c in last.cells])
# notes presence for slides 12,14,27,29,37,40,43 (1-based)
for n in (1, 12, 14, 27, 29, 33, 37, 40, 43):
    s = prs.slides[n-1]
    has = s.has_notes_slide
    txt = ""
    if has and s.notes_slide.notes_text_frame:
        txt = s.notes_slide.notes_text_frame.text[:80].replace("\n"," | ")
    print(n, "notes", has, txt)
