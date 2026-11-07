#!/usr/bin/env python3
# scripts/log_summary/summarize_logs.py
# ─────────────────────────────────────────────────────────────────────────────
# 마을이 하루 로그 요약 (6단계)
#
# 하는 일
#   전날(KST) 로그 파일을 읽어서 사람이 읽는 요약 한 장(.md)을 만든다.
#     - 프론트: logs/frontend/frontend_YYYYMMDD.jsonl  (한 줄 = JSON 1건)
#     - 백엔드: logs/backend/backend_YYYYMMDD.log      ([http] 줄만 읽음)
#     - 결과  : logs/daily/daily_YYYYMMDD.md     (요약 한 장)
#               logs/daily/timeline_YYYYMMDD.log (하루 전체를 사람이 읽는 한 줄 형식으로)
#   (선택) Discord 웹훅 주소가 있으면 짧은 요약을 팀 채널에 올린다.
#
# 사용법 (서버의 /root/mai 에서)
#   python3 scripts/log_summary/summarize_logs.py                 # 어제(KST)
#   python3 scripts/log_summary/summarize_logs.py --date 20261106 # 특정 날짜
#   python3 scripts/log_summary/summarize_logs.py --logs logs-test # 시험 서버 폴더
#
# 원칙
#   - 표준 라이브러리만 쓴다 (서버에 따로 설치할 것 없음)
#   - 파일이 없는 날도 멈추지 않는다 (BE 답신: 로그가 없으면 파일이 안 생김)
#   - 개인정보는 원래 로그에 없지만, 요약에도 세션 번호는 앞 8자리만 쓴다
# ─────────────────────────────────────────────────────────────────────────────
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))          # 서버 시간대는 UTC라서 KST를 직접 계산한다
TIME_FMT = "%Y-%m-%d %H:%M:%S.%f"            # FE·BE 공통 시각 형식 (KST, 밀리초)
WEEKDAY = "월화수목금토일"

SLOW_MS = 3000          # 이보다 오래 걸린 API는 "느린 요청"으로 본다
LATE_SEC = 10           # 이보다 늦게 도착한 로그는 "늦게 도착"으로 본다
IDLE_SCREEN = "A-01"    # 대기 화면 — 여기만 보고 끝난 세션은 "실제 이용"에서 뺀다
TOP_N = 10              # 순위 표 길이

# BE 답신(11/06): 운영 서버에서 AI 요청의 [http] 줄이 [BE]로 잘못 찍히던 기간이 있다
# → 이 경로들은 역할 표시와 상관없이 AI 요청으로 센다
AI_PATHS = re.compile(r"^/api/(ai/|stt|tts|audio/)")

# BE 로그 한 줄: (2026-11-06 16:11:43.891) INFO: [BE][api=GET /api/health][access_log.py:55] [http] GET /api/health 200 0.01s rid=r-...
BE_LINE = re.compile(r"^\((?P<ts>[\d\- :.]+)\)\s+(?P<level>\w+):\s+\[(?P<role>\w+)\](?:\[[^\]]*\])*\s*(?P<msg>.*)$")
BE_HTTP = re.compile(r"\[http\]\s+(?P<method>[A-Z]+)\s+(?P<path>\S+)\s+(?P<status>\d{3})\s+(?P<sec>[\d.]+)s")
BE_RID = re.compile(r"\brid=(?P<rid>\S+)")


# ── 작은 도구들 ──────────────────────────────────────────────────────────────
def parse_time(text):
    """'2026-11-06 17:44:54.991' → datetime. 형식이 틀리면 None"""
    try:
        return datetime.strptime(text, TIME_FMT)
    except (TypeError, ValueError):
        return None


def pct(values, p):
    """백분위수 (p=50 → 중간값, p=95 → 상위 5% 경계). 값이 없으면 None"""
    if not values:
        return None
    s = sorted(values)
    k = min(len(s) - 1, max(0, round(p / 100 * (len(s) - 1))))
    return s[k]


def ms(v):
    """밀리초 숫자 → 보기 좋은 글자"""
    if v is None:
        return "-"
    return f"{v / 1000:.1f}초" if v >= 1000 else f"{int(v)}ms"


def bar(n, top, width=20):
    """텍스트 막대 그래프 (어디서나 보이도록 그림 대신 글자로)"""
    if top <= 0 or n <= 0:
        return ""
    return "█" * max(1, round(n / top * width))


def short_sid(sid):
    """세션 번호는 앞 8자리만 (BE [http] 줄과 같은 길이)"""
    s = str(sid or "")
    return s[2:10] if s.startswith("s-") else s[:8]


def md_table(header, rows):
    """마크다운 표 만들기"""
    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


METHOD_KR = {"button": "버튼", "back": "뒤로", "ai": "AI", "reset": "처음으로", "browser": "브라우저", "init": "시작"}


def human_line(r):
    """로그 1건 → 사람이 읽는 한 줄 (1단계에서 정한 모양)
    [2026-11-06 15:17:32.481] [INFO]  [FE] [세션 b3604a54] [b21c80d] 화면이동  홈 메뉴 → 공동구매 (버튼, 체류 12.3초)
    ★ [FE] = 프론트 로그 표시 (BE 로그의 [BE]·[AI]·[SYS] 와 같은 자리). 'FE'로 검색하면 프론트 줄만 나온다.
      role 칸이 없는 예전 줄도 프론트 파일에서 읽은 것이라 FE 로 찍는다."""
    t, lv = r.get("type"), r.get("level") or ""
    role = r.get("role") or "FE"
    head = f"[{r.get('client_time')}] [{lv}]{' ' * (6 - len(lv))}[{role}] [세션 {short_sid(r.get('session_id'))}] [{r.get('app_version')}] "
    if t == "screen":
        a = r.get("from_name") or r.get("from") or "-"
        b = r.get("to_name") or r.get("to")
        d = f", 체류 {r['dwell_ms'] / 1000:.1f}초" if isinstance(r.get("dwell_ms"), (int, float)) else ""
        body = f"화면이동  {a} → {b} ({METHOD_KR.get(r.get('method'), r.get('method'))}{d})"
    elif t == "click":
        body = f"클릭      {r.get('target')}"
    elif t == "api":
        code = f" {r.get('error_code')}" if r.get("error_code") else ""
        body = f"API       {r.get('method')} {r.get('path')} → {r.get('status')}{code} ({ms(r.get('duration_ms'))})"
    elif t == "error":
        body = f"에러      {(r.get('message') or r.get('kind') or '')[:80]} @{r.get('screen') or '-'}"
    elif t == "session":
        body = f"세션      {r.get('event')}"
    else:
        body = f"{t}"
    return head + body


# ── 파일 읽기 ────────────────────────────────────────────────────────────────
def read_frontend(path):
    """프론트 jsonl → (줄 목록, 깨진 줄 수). 파일이 없으면 ([], 0)"""
    rows, broken = [], 0
    if not os.path.exists(path):
        return rows, broken
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError:
                broken += 1
    return rows, broken


def read_backend(path):
    """백엔드 로그 → [http] 줄만 골라 dict 목록으로. 파일이 없으면 []"""
    out = []
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = BE_LINE.match(line.strip())
            if not m:
                continue
            h = BE_HTTP.search(m.group("msg"))
            if not h:
                continue
            path_ = h.group("path").split("?")[0]
            rid = BE_RID.search(m.group("msg"))
            out.append({
                "time": m.group("ts"),
                "role": "AI" if AI_PATHS.match(path_) else m.group("role"),
                "method": h.group("method"),
                "path": path_,
                "status": int(h.group("status")),
                "ms": float(h.group("sec")) * 1000,
                "rid": rid.group("rid") if rid and rid.group("rid") != "-" else None,
            })
    return out


def git_changes(repo, day):
    """그날(KST) 커밋 목록 [(해시, 작성자, 시각, 제목)]. git이 없거나 저장소가 아니면 []

    ★ git 의 --since 는 날짜가 뒤섞인 기록(리베이스·머지 뒤)에서 일찍 멈춰 커밋을 빠뜨린다.
      그래서 최근 커밋을 넉넉히 받아 와서 날짜는 여기서 직접 거른다.
    """
    try:
        out = subprocess.run(
            ["git", "-C", repo, "log", "--all", "--max-count=2000", "--pretty=format:%h\t%an\t%aI\t%s"],
            capture_output=True, text=True, timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        return []
    if out.returncode != 0:
        return []
    rows = []
    for line in out.stdout.splitlines():
        parts = line.split("\t", 3)
        if len(parts) < 4:
            continue
        h, author, iso, subject = parts
        try:
            t = datetime.fromisoformat(iso).astimezone(KST)  # 작성 시각을 KST로
        except ValueError:
            continue
        if t.date() == day.date():
            rows.append((h, author, t.strftime("%H:%M"), subject))
    return sorted(rows, key=lambda r: r[2])


# ── 요약 만들기 ──────────────────────────────────────────────────────────────
def summarize(day, fe, fe_broken, be, commits, fe_path, be_path):
    """읽은 로그 → (마크다운 전체, Discord용 짧은 글)"""
    L = []  # 마크다운 줄을 모은다
    title = f"{day:%Y-%m-%d} ({WEEKDAY[day.weekday()]})"
    L.append(f"# 마을이 하루 로그 요약 — {title}")
    L.append("")
    L.append(f"> 만든 시각 {datetime.now(KST):%Y-%m-%d %H:%M} KST · "
             f"프론트 `{os.path.basename(fe_path)}` {'있음' if fe or fe_broken else '**없음**'} · "
             f"백엔드 `{os.path.basename(be_path)}` {'있음' if be else '**없음**'}")
    L.append("")

    # 종류별로 나누기
    by_type = defaultdict(list)
    for r in fe:
        by_type[r.get("type")].append(r)
    screens, clicks, apis, errors = by_type["screen"], by_type["click"], by_type["api"], by_type["error"]

    # 세션: 대기 화면만 보고 끝난 세션(화면이 혼자 켜져 있던 것)은 "실제 이용"에서 뺀다
    sess_screens = defaultdict(set)
    sess_clicks = Counter()
    for r in screens:
        sess_screens[r.get("session_id")].add(r.get("to"))
    for r in clicks:
        sess_clicks[r.get("session_id")] += 1
    all_sessions = {r.get("session_id") for r in fe if r.get("session_id")}
    used = {s for s in all_sessions if sess_clicks[s] > 0 or (sess_screens[s] - {IDLE_SCREEN})}

    fe_err = sorted((r for r in fe if r.get("level") == "ERROR"), key=lambda r: r.get("client_time") or "")
    fe_warn = [r for r in fe if r.get("level") == "WARN"]
    be_5xx = [r for r in be if r["status"] >= 500]

    # ── 1. 한눈에 ──
    L.append("## 1. 한눈에")
    L.append("")
    L.append(md_table(["항목", "값"], [
        ["실제 이용 세션 (대기 화면만 본 것 제외)", f"**{len(used)}**  (전체 {len(all_sessions)})"],
        ["화면 이동", len(screens)],
        ["버튼 누름", len(clicks)],
        ["API 호출 (프론트 기준)", len(apis)],
        ["에러 (ERROR)", f"**{len(fe_err)}**"],
        ["주의 (WARN)", len(fe_warn)],
        ["백엔드 요청 / 5xx", f"{len(be)} / {len(be_5xx)}"],
    ]))
    L.append("")

    # ── 2. 시간대별 이용 ──
    L.append("## 2. 시간대별 이용 (화면 이동 + 버튼 누름)")
    L.append("")
    hours = Counter()
    for r in screens + clicks:
        t = parse_time(r.get("client_time"))
        if t:
            hours[t.hour] += 1
    if hours:
        top = max(hours.values())
        L.append("```")
        for h in range(24):
            if hours[h]:
                L.append(f"{h:02d}시 {bar(hours[h], top):<20} {hours[h]}")
        L.append("```")
    else:
        L.append("이용 기록이 없어요.")
    L.append("")

    # ── 3. 화면 ──
    L.append("## 3. 많이 본 화면")
    L.append("")
    visits = Counter(r.get("to") for r in screens)
    names = {}
    for r in screens:  # 화면 이름은 처음 보이는 것으로 (이름이 빈 줄이 있어도 한 줄로 묶이게)
        if r.get("to_name") and r.get("to") not in names:
            names[r.get("to")] = r["to_name"]
    dwell = defaultdict(list)  # 화면별 체류 시간 (떠날 때 기록되므로 from 기준)
    for r in screens:
        if r.get("from") and isinstance(r.get("dwell_ms"), (int, float)):
            dwell[r.get("from")].append(r["dwell_ms"])
    if visits:
        top = visits.most_common(1)[0][1]
        L.append(md_table(["화면", "방문", "", "체류 중간값"], [
            [f"{code} {names.get(code, '')}".strip(), n, bar(n, top, 12), ms(pct(dwell.get(code), 50))]
            for code, n in visits.most_common(TOP_N)
        ]))
    else:
        L.append("화면 이동 기록이 없어요.")
    L.append("")

    # 이동 방식 + 자주 다닌 길
    methods = Counter(r.get("method") for r in screens)
    if methods:
        L.append("**이동 방식:** " + " · ".join(f"{k} {v}" for k, v in methods.most_common()))
        L.append("")
    paths = Counter((r.get("from"), r.get("to")) for r in screens if r.get("from"))
    if paths:
        L.append("**자주 다닌 길**")
        L.append("")
        L.append(md_table(["출발 → 도착", "횟수"], [[f"{a} → {b}", n] for (a, b), n in paths.most_common(TOP_N)]))
        L.append("")

    # ── 4. 버튼 ──
    L.append("## 4. 많이 누른 버튼")
    L.append("")
    targets = Counter(r.get("target") for r in clicks if r.get("target"))
    if targets:
        top = targets.most_common(1)[0][1]
        L.append(md_table(["버튼 (화면코드_이름)", "누름", ""], [
            [t, n, bar(n, top, 12)] for t, n in targets.most_common(TOP_N)
        ]))
    else:
        L.append("버튼 누름 기록이 없어요.")
    L.append("")

    # ── 5. API ──
    L.append("## 5. API (프론트에서 본 결과)")
    L.append("")
    by_path = defaultdict(list)
    for r in apis:
        by_path[(r.get("method"), r.get("path"))].append(r)
    be_by_path = defaultdict(list)
    for r in be:
        be_by_path[(r["method"], r["path"])].append(r["ms"])
    if by_path:
        rows = []
        for (m, p), rs in sorted(by_path.items(), key=lambda kv: -len(kv[1]))[:15]:
            durs = [r["duration_ms"] for r in rs if isinstance(r.get("duration_ms"), (int, float))]
            fails = [r for r in rs if r.get("level") in ("WARN", "ERROR")]
            rows.append([f"{m} {p}", len(rs), f"{len(fails)} ({len(fails) / len(rs):.0%})",
                         ms(pct(durs, 50)), ms(pct(durs, 95)), ms(pct(be_by_path.get((m, p)), 95))])
        L.append(md_table(["API", "호출", "실패", "중간값", "느린 5%", "서버 처리(느린 5%)"], rows))
        L.append("")
        L.append("> \"느린 5%\" = 100번 중 가장 느린 5번이 이 시간보다 오래 걸렸다는 뜻이에요. "
                 "프론트 시간과 서버 처리 시간 차이가 크면 서버가 아니라 인터넷 구간이 느린 거예요.")
    else:
        L.append("API 기록이 없어요.")
    L.append("")

    # ── 6. 에러 ──
    L.append(f"## 6. 에러 목록 ({len(fe_err)}건)")
    L.append("")
    if fe_err:
        kinds = Counter((r.get("type"), r.get("path") or r.get("kind"), r.get("error_code")) for r in fe_err)
        L.append("**묶어 보기**")
        L.append("")
        L.append(md_table(["종류", "어디", "코드", "건수"], [[t, w, c or "-", n] for (t, w, c), n in kinds.most_common()]))
        L.append("")
        L.append("<details><summary>하나씩 보기 (최대 30건)</summary>")
        L.append("")
        L.append(md_table(["시각", "화면", "종류", "내용", "세션"], [
            [(r.get("client_time") or "")[11:19], r.get("screen") or "-", r.get("type"),
             (r.get("path") or r.get("message") or r.get("kind") or "")[:60] + (f" ({r.get('error_code')})" if r.get("error_code") else ""),
             short_sid(r.get("session_id"))]
            for r in fe_err[:30]
        ]))
        L.append("")
        L.append("</details>")
    else:
        L.append("에러가 없어요. 👍")
    L.append("")

    # ── 7. 느린 요청 ──
    slow = sorted([r for r in apis if isinstance(r.get("duration_ms"), (int, float)) and r["duration_ms"] >= SLOW_MS],
                  key=lambda r: -r["duration_ms"])
    L.append(f"## 7. 느린 요청 ({ms(SLOW_MS)} 이상, {len(slow)}건)")
    L.append("")
    if slow:
        be_by_rid = {r["rid"]: r for r in be if r.get("rid")}
        L.append(md_table(["시각", "API", "프론트", "서버 처리", "화면"], [
            [(r.get("client_time") or "")[11:19], f"{r.get('method')} {r.get('path')}", ms(r["duration_ms"]),
             ms(be_by_rid[r["request_id"]]["ms"]) if r.get("request_id") in be_by_rid else "-", r.get("screen") or "-"]
            for r in slow[:TOP_N]
        ]))
    else:
        L.append("느린 요청이 없어요.")
    L.append("")

    # ── 8. 프론트 ↔ 백엔드 연결 (요청 ID) ──
    L.append("## 8. 프론트 ↔ 백엔드 연결 (요청 ID)")
    L.append("")
    be_rids = {r["rid"]: r for r in be if r.get("rid")}
    pairs = [(r, be_rids[r["request_id"]]) for r in apis if r.get("request_id") in be_rids]
    sent = [r for r in apis if r.get("status")]  # status 0 은 서버에 닿지 못한 요청
    if apis:
        gaps = [f["duration_ms"] - b["ms"] for f, b in pairs if isinstance(f.get("duration_ms"), (int, float))]
        L.append(md_table(["항목", "값"], [
            ["서버에 닿은 프론트 요청", len(sent)],
            ["백엔드 로그에서 짝을 찾은 요청", f"{len(pairs)} ({len(pairs) / max(1, len(sent)):.0%})"],
            ["인터넷 구간 시간 (프론트 − 서버) 중간값 / 느린 5%", f"{ms(pct(gaps, 50))} / {ms(pct(gaps, 95))}"],
        ]))
        L.append("")
        L.append("> 짝을 찾은 비율이 낮으면 백엔드 `[http]` 줄에 `rid=` 가 빠졌거나, 다른 서버 로그를 읽은 거예요.")
    else:
        L.append("API 기록이 없어 비교할 수 없어요.")
    L.append("")

    # ── 8-1. 세션별 흐름 (많이 쓴 세션 5개, 사람이 읽는 한 줄 형식) ──
    L.append("## 8-1. 세션별 흐름 (많이 이용한 5개 · 성공한 API는 뺌)")
    L.append("")
    if used:
        per = defaultdict(list)
        for r in fe:
            # 성공한 API(INFO)는 빼고 흐름만 — 대기 화면 정보처럼 자동으로 도는 요청이 흐름을 가린다
            if r.get("session_id") in used and r.get("type") in ("screen", "click", "error", "api") \
                    and not (r.get("type") == "api" and r.get("level") == "INFO"):
                per[r["session_id"]].append(r)
        for sid, rs in sorted(per.items(), key=lambda kv: -len(kv[1]))[:5]:
            rs.sort(key=lambda r: r.get("client_time") or "")
            L.append(f"<details><summary>세션 {short_sid(sid)} · {(rs[0].get('client_time') or '')[11:16]}~"
                     f"{(rs[-1].get('client_time') or '')[11:16]} · {len(rs)}줄</summary>")
            L.append("")
            L.append("```")
            L += [human_line(r) for r in rs[:80]]
            if len(rs) > 80:
                L.append(f"... (나머지 {len(rs) - 80}줄은 timeline 파일에서)")
            L.append("```")
            L.append("")
            L.append("</details>")
            L.append("")
    else:
        L.append("실제 이용 세션이 없어요.")
        L.append("")

    # ── 9. 코드 변경 ──
    L.append(f"## 9. 오늘의 코드 변경 ({len(commits)}건)")
    L.append("")
    if commits:
        L.append(md_table(["시각", "커밋", "작성자", "내용"], [[t, f"`{h}`", a, s[:80]] for h, a, t, s in commits]))
    else:
        L.append("커밋이 없거나, 이 서버에서 git 기록을 읽을 수 없어요.")
    L.append("")

    # ── 10. 로그 점검 ──
    L.append("## 10. 로그 점검")
    L.append("")
    delays = []
    for r in fe:
        c, s = parse_time(r.get("client_time")), parse_time(r.get("server_time"))
        if c and s:
            delays.append((s - c).total_seconds())
    versions = Counter(r.get("app_version") for r in fe)
    L.append(md_table(["항목", "값", "기준"], [
        ["깨진 줄", fe_broken, "0이어야 정상"],
        ["도착 지연 중간값 / 최대", f"{pct(delays, 50) or 0:.1f}초 / {max(delays) if delays else 0:.1f}초", "중간값 5초 안팎"],
        [f"{LATE_SEC}초 넘게 늦게 도착", sum(1 for d in delays if d > LATE_SEC), "서버·인터넷이 끊겼던 시간에 몰려 있으면 정상"],
        ["기기 시계가 빠른 줄 (지연 음수)", sum(1 for d in delays if d < -1), "0이어야 정상"],
        ["앱 버전", ", ".join(f"`{v}` {n}" for v, n in versions.most_common()) or "-", "`dev`만 있으면 커밋 번호 미적용"],
    ]))
    L.append("")
    L.append("---")
    L.append("AICA 인공지능융합사업단 | 인공지능사관학교 AI서비스 기획반 · 자동 생성 (summarize_logs.py)")

    # Discord용 짧은 글 (2000자 제한)
    top_err = Counter((r.get("path") or r.get("kind"), r.get("error_code")) for r in fe_err).most_common(3)
    short = [
        f"📋 **마을이 하루 로그 — {title}**",
        f"이용 세션 **{len(used)}** · 화면 이동 {len(screens)} · 버튼 {len(clicks)} · API {len(apis)}",
        f"에러 **{len(fe_err)}** · 주의 {len(fe_warn)} · 느린 요청 {len(slow)} · 백엔드 5xx {len(be_5xx)}",
    ]
    if top_err:
        short.append("많이 난 에러: " + ", ".join(f"{w} {c or ''}({n})" for (w, c), n in top_err))
    short.append(f"자세히: `logs/daily/daily_{day:%Y%m%d}.md`")
    return "\n".join(L) + "\n", "\n".join(short)[:1900]


def post_discord(url, text):
    """Discord 웹훅으로 짧은 요약 올리기. 실패해도 요약 파일 만들기는 성공으로 둔다"""
    req = urllib.request.Request(url, data=json.dumps({"content": text}).encode("utf-8"),
                                 headers={"Content-Type": "application/json", "User-Agent": "maeuli-log-summary"})
    try:
        urllib.request.urlopen(req, timeout=15).read()
        print("Discord 전송 완료")
    except Exception as e:  # 네트워크 오류 등 — 요약은 이미 저장됨
        print(f"Discord 전송 실패: {e}", file=sys.stderr)


def main(argv=None):
    ap = argparse.ArgumentParser(description="마을이 하루 로그 요약")
    ap.add_argument("--date", help="YYYYMMDD (없으면 어제, KST)")
    ap.add_argument("--logs", default="logs", help="로그 폴더 (운영 logs / 시험 logs-test / 시연 logs-demo)")
    ap.add_argument("--repo", default=".", help="코드 변경을 읽을 git 저장소 위치")
    ap.add_argument("--no-discord", action="store_true", help="Discord에 올리지 않기")
    a = ap.parse_args(argv)

    day = (datetime.strptime(a.date, "%Y%m%d") if a.date
           else (datetime.now(KST) - timedelta(days=1)).replace(tzinfo=None))
    ymd = f"{day:%Y%m%d}"
    fe_path = os.path.join(a.logs, "frontend", f"frontend_{ymd}.jsonl")
    be_path = os.path.join(a.logs, "backend", f"backend_{ymd}.log")

    fe, fe_broken = read_frontend(fe_path)
    be = read_backend(be_path)
    commits = git_changes(a.repo, day)
    md, short = summarize(day, fe, fe_broken, be, commits, fe_path, be_path)

    out_dir = os.path.join(a.logs, "daily")
    os.makedirs(out_dir, exist_ok=True)
    out_path = os.path.join(out_dir, f"daily_{ymd}.md")
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(md)
    # 하루 전체를 사람이 읽는 한 줄 형식으로 (시각 순) — 문제 시각 앞뒤를 볼 때 쓴다
    tl_path = os.path.join(out_dir, f"timeline_{ymd}.log")
    with open(tl_path, "w", encoding="utf-8") as f:
        f.writelines(human_line(r) + "\n" for r in sorted(fe, key=lambda r: r.get("client_time") or ""))
    print(f"타임라인 저장: {tl_path}")
    print(f"요약 저장: {out_path} (프론트 {len(fe)}줄 · 백엔드 [http] {len(be)}줄 · 커밋 {len(commits)}건)")

    hook = os.environ.get("DISCORD_WEBHOOK_URL")
    if hook and not a.no_discord:
        post_discord(hook, short)
    return 0


if __name__ == "__main__":
    sys.exit(main())
