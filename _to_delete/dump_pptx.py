# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
import re

path = r"C:\projects\명세서\260929_화면설계서.pptx"
prs = Presentation(path)
out = []
out.append(f"slides={len(prs.slides)} size={prs.slide_width}x{prs.slide_height}")

def shape_text(shape, acc):
    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for s in shape.shapes:
            shape_text(s, acc)
        return
    if shape.has_text_frame:
        t = "\n".join(p.text for p in shape.text_frame.paragraphs).strip()
        if t:
            acc.append(t)
    if shape.has_table:
        for row in shape.table.rows:
            cells = [c.text.strip().replace("\n", " ") for c in row.cells]
            acc.append(" | ".join(cells))

for i, slide in enumerate(prs.slides, 1):
    texts = []
    for shape in slide.shapes:
        shape_text(shape, texts)
    notes = ""
    if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
        notes = slide.notes_slide.notes_text_frame.text.strip()
    blob = "\n".join(texts)
    interesting = re.search(r"요일|9월|달력|S-\d|화면", blob + notes)
    if i <= 25 or interesting:
        out.append(f"\n===== SLIDE {i} =====")
        out.append(blob[:4000])
        if notes:
            out.append("--- NOTES ---")
            out.append(notes[:2000])

open(r"C:\projects\maeuli\_to_delete\pptx_dump.txt", "w", encoding="utf-8").write("\n".join(out))
print("wrote", len(out))
