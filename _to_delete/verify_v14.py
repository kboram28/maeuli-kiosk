# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
p = Presentation(r"C:\projects\명세서\260929_화면설계서_v1.4.pptx")
lines = []
# changelog last row
for sh in p.slides[1].shapes:
    if sh.has_table:
        row = sh.table.rows[len(sh.table.rows)-1]
        lines.append(" | ".join(c.text.replace("\n"," ")[:200] for c in row.cells))
# search key phrases
needles = ["01_화면 복사본 반영", "부분 반영", "v1.4", "9월 9일 월요일", "9월 27일 금요일"]
found = {n: 0 for n in needles}
def walk(shape):
    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for c in shape.shapes:
            walk(c)
        return
    texts = []
    if shape.has_text_frame:
        texts.append(shape.text_frame.text)
    if shape.has_table:
        for row in shape.table.rows:
            for cell in row.cells:
                texts.append(cell.text)
    for t in texts:
        for n in needles:
            found[n] += t.count(n)
for slide in p.slides:
    for sh in slide.shapes:
        walk(sh)
lines.append(str(found))
# export slide 37 picture
slide = p.slides[36]
for sh in slide.shapes:
    if sh.shape_type == MSO_SHAPE_TYPE.PICTURE:
        blob = sh.image.blob
        open(r"C:\projects\maeuli\_to_delete\screens\slide37.png","wb").write(blob)
        lines.append(f"slide37 {len(blob)} {blob[:8]}")
open(r"C:\projects\maeuli\_to_delete\verify_v14.txt","w",encoding="utf-8").write("\n".join(lines))
print("ok")
