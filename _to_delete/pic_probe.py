# -*- coding: utf-8 -*-
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
prs = Presentation(r"C:\projects\명세서\260929_화면설계서.pptx")
for i, slide in enumerate(prs.slides, 1):
    pics = []
    def walk(shape):
        if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
            for s in shape.shapes:
                walk(s)
        elif shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
            pics.append((shape.width, shape.height))
    for shape in slide.shapes:
        walk(shape)
    if pics:
        print(i, len(pics), pics[:4])
