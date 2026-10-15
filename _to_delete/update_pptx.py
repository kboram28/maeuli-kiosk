# -*- coding: utf-8 -*-
from copy import deepcopy
from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE
from lxml import etree

src = r"C:\projects\명세서\260929_화면설계서.pptx"
img_dir = r"C:\projects\maeuli\_to_delete\screens"
NSMAP = {"a": "http://schemas.openxmlformats.org/drawingml/2006/main",
         "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}

slide_images = {
    37: "s09.png",
    38: "s10.png",
    39: "s11.png",
    40: "s12.png",
    41: "s13.png",
    42: "s14.png",
    43: "s15.png",
    44: "s16.png",
    45: "s17.png",
    46: "s18.png",
    57: "s27.png",
}

pairs = [
    ("교정 기준 (부분 반영): 2026-09-01은 화요일. Figma 원본이 일요일 칸이면 이미지 교체 전까지 이 기준을 따른다.",
     "01_화면 복사본 반영: 달력 1일은 화요일. 앞주는 8월 30·31일과 9월 1~12일, 다음 장 S-09b는 9월 13~26일. 날짜 툴팁 「9월 9일 월요일」은 아직 수요일로 남아 있음."),
    ("교정 기준 (부분 반영): 2026-09-12는 토요일. Figma 원본이 목요일이면 이미지 교체 전까지 이 기준을 따른다.",
     "01_화면 복사본 반영: S-12·S-27은 「9월 12일 토요일」."),
    ("교정 기준 (부분 반영): 2026-09-10은 목요일. Figma 원본이 화요일이면 이미지 교체 전까지 이 기준을 따른다.",
     "01_화면 복사본 반영: S-15·S-16·S-16x는 「9월 10일 목요일」."),
    ("✗ 1일이 일요일 칸(2026-09-01은 화요일)",
     "복사본 달력은 1일이 화요일 칸(2026-09-01)"),
    ("✗ 「9월 12일 목요일」 → 토요일(S-27 같음)",
     "복사본은 「9월 12일 토요일」(S-27 같음)"),
    ("✗ 「9월 10일 화요일」 → 목요일(S-16·S-16x 같음)",
     "복사본은 「9월 10일 목요일」(S-16·S-16x 같음)"),
    ("✗ 달력 1일이 일요일 칸 — 2026-09-01은 화요일",
     "✓ 복사본 달력은 1일이 화요일 칸(2026-09-01)"),
    ("✗ 「9월 10일 화요일」 → 목요일",
     "✓ 「9월 10일 목요일」(복사본 반영)"),
    ("✗ 「9월 12일 목요일」 → 2026-09-12는 토요일",
     "✓ 「9월 12일 토요일」(복사본 S-12·S-27 반영)"),
    ("9월 10일 화요일 → 목요일",
     "9월 10일 목요일 — 01_화면 복사본 반영"),
    ("9월 12일 목요일 → 토요일",
     "9월 12일 토요일 — 01_화면 복사본 반영"),
    ("1일이 일요일 칸 → 2026-09-01은 화요일 → 1일을 화요일 칸으로",
     "1일은 화요일 칸 — 01_화면 복사본 반영(8/30~9/12, 다음 장 9/13~26)"),
    ("※ 요일은 2026년 달력으로 계산해 확인 — 코드는 서버 날짜에서 요일을 만들어 틀리지 않음, Figma 시안만 고치면 됨",
     "※ 2026-09-29 01_화면 복사본 재대조: 달력·9월 10일·9월 12일은 반영됨. 남은 문구 — 9월 24일 화요일(S-01·S-05·S-05b·S-05d·S-25·T-01 → 목요일), 9월 27일 금요일(S-03 → 일요일), 9월 9일 월요일(S-09a 툴팁 → 수요일)."),
    ("Figma 77:728 · 빈 값 79:823 — SES-06 필드와 일치 ✓",
     "Figma 77:728 · 빈 값 79:823 — SES-06 필드와 일치 ✓ · 복사본 「9월 24일 화요일」은 목요일로 남아 있음(S-05·S-25·T-01 같음)"),
    ("Figma 77:768 · 빈 값 79:863 — 마트 이름·건수 없음 ✓ · ✗ 마감에 시각 없음 → 「9월 29일 화요일 저녁 6시까지」(v15 18:00)",
     "Figma 77:768 · 빈 값 79:863 — 마트 이름·건수 없음 ✓ · ✗ 마감에 시각 없음 → 「9월 29일 화요일 저녁 6시까지」(v15 18:00) · 복사본 「9월 27일 금요일 마감」은 일요일"),
    ("✗ 「9월 24일 화요일」→목요일",
     "✗ 「9월 24일 화요일」→목요일 — 01_화면 복사본에 아직 화요일"),
    ("화면설계서 v1.3", "화면설계서 v1.4"),
    ("확정: 용어·화면 제목·공통 상태·흐름  |  팀 결정: 복지정보 G3 여부 · S-21 메모 필드명  |  v1.2를 대체",
     "확정: 용어·화면 제목·공통 상태·흐름·품앗이 달력 요일  |  팀 결정: 복지정보 G3 여부 · S-21 메모 필드명  |  남은 요일 문구 3건  |  v1.3을 대체"),
]

prs = Presentation(src)
counts = {}

def replace_tf(tf):
    for p in tf.paragraphs:
        if not p.runs:
            continue
        full = "".join(r.text for r in p.runs)
        new = full
        for old, nxt in pairs:
            if old in new:
                new = new.replace(old, nxt)
                counts[old] = counts.get(old, 0) + 1
        if new != full:
            p.runs[0].text = new
            for r in p.runs[1:]:
                r.text = ""

def walk(shape):
    if shape.shape_type == MSO_SHAPE_TYPE.GROUP:
        for s in shape.shapes:
            walk(s)
        return
    if shape.has_text_frame:
        replace_tf(shape.text_frame)
    if shape.has_table:
        for row in shape.table.rows:
            for cell in row.cells:
                replace_tf(cell.text_frame)

for slide in prs.slides:
    for shape in slide.shapes:
        walk(shape)
    if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
        replace_tf(slide.notes_slide.notes_text_frame)

def first_picture(slide):
    for shape in slide.shapes:
        if shape.shape_type == MSO_SHAPE_TYPE.PICTURE:
            return shape
    return None

replaced = []
for num, name in slide_images.items():
    path = img_dir + "\\" + name
    data = open(path, "rb").read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise SystemExit("not png " + name)
    slide = prs.slides[num - 1]
    shape = first_picture(slide)
    if shape is None:
        raise SystemExit("no picture on slide " + str(num))
    _, rId = slide.part.get_or_add_image_part(path)
    blip = shape._element.find(".//{http://schemas.openxmlformats.org/drawingml/2006/main}blip")
    blip.set("{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed", rId)
    replaced.append(num)

# changelog row
slide2 = prs.slides[1]
table = None
for shape in slide2.shapes:
    if shape.has_table:
        table = shape.table
        break
tbl = table._tbl
new_tr = deepcopy(tbl.tr_lst[-1])
tbl.append(new_tr)
row = table.rows[len(table.rows) - 1]
values = [
    "1.4",
    "2026.09.29",
    "- 01_화면 복사본 재대조. 품앗이 달력 화면 11장(S-09~S-18·S-27)을 복사본 이미지로 교체 - 1일은 화요일, 9월 10일은 목요일, 9월 12일은 토요일로 반영 - 남은 문구: 9월 24일 화요일 6곳, 9월 27일 금요일(S-03), 9월 9일 월요일(S-09a 툴팁)",
    "Front 담당",
    "PM 역할 검수 예정",
]
for i, val in enumerate(values):
    cell = row.cells[i]
    paras = list(cell.text_frame.paragraphs)
    p0 = paras[0]
    if p0.runs:
        p0.runs[0].text = val
        for r in p0.runs[1:]:
            r.text = ""
    else:
        p0.text = val
    for extra in paras[1:]:
        extra._p.getparent().remove(extra._p)

out = r"C:\projects\명세서\260929_화면설계서_v1.4.pptx"
prs.save(out)
print("saved", out)
missing = [old for old, _ in pairs if old not in counts]
print("images", replaced)
print("missing", len(missing))
for m in missing:
    print("MISS", m[:80])
print("hits", sum(counts.values()))
