# -*- coding: utf-8 -*-
from pptx import Presentation
prs = Presentation(r"C:\projects\명세서\260929_화면설계서.pptx")
out = []
for i, slide in enumerate(prs.slides, 1):
    title = ""
    for shape in slide.shapes:
        if shape.has_text_frame:
            t = shape.text_frame.text.strip().split("\n")[0]
            if t:
                title = t
                break
    out.append(f"{i}\t{title[:80]}")
open(r"C:\projects\maeuli\_to_delete\titles.txt","w",encoding="utf-8").write("\n".join(out))
print("ok", len(out))
