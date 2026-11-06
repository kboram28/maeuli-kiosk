#!/usr/bin/env python3
"""logs/ai/ai_turns_*.jsonl -> 테스트 엑셀(실패 구간 기록) 자동 기록기.

python auto_test_logger.py --excel "C:/Users/grego/Downloads/음성_STT_화면_TTS_연결_점검표.xlsx" --log-dir ./logs/ai

- 서버(app/ai/turn_log.py)가 stt -> chat -> tts 순서로 남기는 기록을 발화 하나씩 묶어서,
  엑셀 '실패 구간 기록' 시트의 다음 빈 대본 행에 채운다. 시작 시점 이후에 추가된 기록만 본다.
- 결과는 원본 옆 <원본이름>_자동기록.xlsx 에 저장한다. 그 파일이 이미 있으면 이어서 기록한다.
- 화면 실제 이동(I)·TTS 들림(J)은 서버 기록만으로 알 수 없어 비워 둔다. 사람이 체크한다.
- 한 행 = 발화 하나. 실패해서 다시 말하면 다음 대본 행에 기록되므로, 다시 말할 문장은 엑셀에 행을 추가해 둔다.
"""
import argparse
import json
import re
import time
from copy import copy
from pathlib import Path

from openpyxl import load_workbook

SHEET = '실패 구간 기록'
START_ROW = 6
END_ROW = 505
# A:M 은 원본 표, N:Q 는 이 스크립트가 덧붙이는 측정치
EXTRA_HEADERS = {'N': 'STT 처리시간 (초)', 'O': 'chat 처리시간 (초)', 'P': 'TTS 합성 텍스트 (로그)',
                 'Q': '녹음 길이 audio_sec (초)'}
EXTRA_WIDTHS = {'N': 14, 'O': 14, 'P': 48, 'Q': 14}


def clean_text(value):
    return re.sub(r'[^0-9a-z가-힣]', '', str(value or '').lower())


def norm_action(value):
    # 'OPEN_NOTICE_LIST / C-01' 과 ' OPEN_NOTICE_LIST/C-01' 을 같게 본다
    return re.sub(r'\s*/\s*', ' / ', str(value or '').strip())


def fmt_action(action, screen):
    return f'{action or "(없음)"} / {screen or "(없음)"}'


def sec(ms):
    return round(ms / 1000, 3) if isinstance(ms, (int, float)) else None


class Workbook:
    """엑셀을 메모리에 들고 있다가 발화마다 저장한다. 저장이 막혀도(엑셀로 열어 둠) 다음 저장 때 다시 시도한다."""

    def __init__(self, source: Path, output: Path):
        self.output = output
        self.wb = load_workbook(output if output.is_file() else source)
        if SHEET not in self.wb.sheetnames:
            raise SystemExit(f"'{SHEET}' 시트가 없습니다. 엑셀을 확인하세요.")
        self.sheet = self.wb[SHEET]
        for col, header in EXTRA_HEADERS.items():
            cell = self.sheet[f'{col}5']
            if cell.value != header:
                cell.value = header
                cell._style = copy(self.sheet['M5']._style)  # 원본 머리글(M5)과 같은 모양
            self.sheet.column_dimensions[col].width = EXTRA_WIDTHS[col]

    def next_row(self):
        # 대본(B)이 있고 결과 칸(D·F·H·L)이 모두 빈 첫 행. STT 실패 행도 L 이 채워지므로 덮어쓰지 않는다.
        for row in range(START_ROW, END_ROW + 1):
            get = lambda col: self.sheet[f'{col}{row}'].value
            if get('B') not in (None, '') and all(get(c) in (None, '') for c in 'DFHL'):
                return row
        return None

    def save(self):
        try:
            self.wb.save(self.output)
            return True
        except PermissionError:
            print(f'  ! {self.output.name} 이(가) 열려 있어 저장하지 못했어요. 닫으면 다음 발화 때 같이 저장됩니다.', flush=True)
            return False


class LogTail:
    """파일 끝에 새로 붙은 줄만 읽는다. 시작할 때 이미 있던 줄은 건너뛴다."""

    def __init__(self, directory: Path, pattern: str):
        self.directory = directory
        self.pattern = pattern
        self.positions = {path: path.stat().st_size for path in directory.glob(pattern)}
        self.partial = {}

    def read_new(self):
        records = []
        for path in sorted(self.directory.glob(self.pattern)):
            position = self.positions.get(path, 0)
            if path.stat().st_size < position:  # 파일이 새로 만들어짐
                position = 0
                self.partial[path] = b''
            with path.open('rb') as handle:
                handle.seek(position)
                data = handle.read()
                self.positions[path] = handle.tell()
            chunks = (self.partial.get(path, b'') + data).split(b'\n')
            self.partial[path] = chunks.pop()
            for chunk in chunks:
                if not chunk.strip():
                    continue
                try:
                    records.append(json.loads(chunk.decode('utf-8')))
                except (ValueError, UnicodeDecodeError) as exc:
                    print(f'  ! 잘못된 JSONL 행 건너뜀: {exc}', flush=True)
        return records


def route_confidence(detail):
    """_detail.jsonl 의 Supervisor(jev) 라우팅 confidence. 없으면 None."""
    for run in (detail or {}).get('runs') or []:
        if run.get('kind') == 'jev' and run.get('node') == 'supervisor':
            route = (run.get('output') or {}).get('route')
            if isinstance(route, dict) and 'confidence' in route:
                return route['confidence']
    return None


def answer_tts(turn):
    """이 발화의 답으로 읽은 tts 만 고른다. 화면 안내 멘트("원하는 메뉴를 눌러주세요" 등)는 뺀다."""
    chat = turn['chat']
    if chat:
        speech = chat.get('speech_sentences')
        response = chat.get('response') or ''
        # 프론트는 speech_sentences 가 있으면 그것만, 없으면 response 를 줄 단위로 읽는다 (runAiTurn.js)
        if speech:
            return [t for t in turn['tts'] if t.get('ts', '') >= chat['ts'] and t.get('text') in speech]
        return [t for t in turn['tts'] if t.get('ts', '') >= chat['ts'] and t.get('text') and t['text'] in response]
    # STT 실패: 바로 뒤에 읽는 "잘 못 들었어요…" 안내만 남긴다
    return [t for t in turn['tts'] if '잘 못 들었어요' in str(t.get('text'))][:1]


def record_turn(book: Workbook, turn: dict, slow_sec: float):
    row = book.next_row()
    if row is None:
        print('  ! 기록할 대본 행이 없습니다. 엑셀에 문장을 추가하세요.', flush=True)
        return
    sheet = book.sheet
    script = sheet[f'B{row}'].value
    stt, chat = turn['stt'], turn['chat']
    tts = answer_tts(turn)

    agent = chat.get('selected_agent') if chat else None
    confidence = route_confidence(turn.get('detail'))
    route = f'{agent or "(없음)"} / {confidence if confidence is not None else "미기록"}' if chat else ''
    action = fmt_action(chat.get('action'), chat.get('screen')) if chat else ''

    fail = []
    if stt.get('error') or not stt.get('text'):
        fail.append(f'S: STT 오류({stt.get("error") or "빈 결과"})')
    elif clean_text(script) != clean_text(stt['text']):
        fail.append('S?: 대본과 전사 차이(확인 필요)')  # 뜻이 같은지는 사람이 판단
    if not stt.get('error'):
        if not chat:
            fail.append('A: chat 로그 없음')
        else:
            expected_agent = str(sheet[f'E{row}'].value or '').strip()
            if expected_agent and agent != expected_agent:
                fail.append('R: 라우팅 불일치')
            if chat.get('error') or chat.get('trace_errors'):
                fail.append(f'A: chat 오류({chat.get("error") or "trace_errors"})')
            expected_action = norm_action(sheet[f'G{row}'].value)
            if expected_action and norm_action(action) != expected_action:
                fail.append('A?: action/screen 불일치')
            if chat.get('screen') is None and not chat.get('should_end'):
                fail.append('A?: screen null')
            if any(t.get('error') for t in tts):
                fail.append('T: TTS 합성 오류')
            elif not tts:
                fail.append('T?: 답 TTS 기록 없음')

    stt_ms = stt.get('ms')
    chat_ms = (chat.get('ms') or {}).get('total') if chat and isinstance(chat.get('ms'), dict) else None
    total = round((stt_ms or 0) / 1000 + (chat_ms or 0) / 1000, 3) if stt_ms is not None else None
    if total is not None and total > slow_sec and not any(f.startswith(('S:', 'A:')) for f in fail):
        fail.append(f'L: 지연({total}초 > {slow_sec}초)')

    values = {
        'D': stt.get('text') or '',
        'F': route,
        'H': action,
        'L': '; '.join(fail) if fail else '서버 로그상 정상 (화면·청취 확인 필요)',
        'M': total,
        'N': sec(stt_ms),
        'O': sec(chat_ms),
        'P': ' / '.join(str(t.get('text')) for t in tts),
        'Q': stt.get('audio_sec'),
    }
    # K(TTS로 들린 내용)는 비어 있을 때만 합성 문장으로 미리 채워 둔다. 실제로 들렸는지는 J 에 사람이 체크.
    if sheet[f'K{row}'].value in (None, '') and tts:
        values['K'] = ' '.join(str(t.get('text')) for t in tts)
    for col, value in values.items():
        sheet[f'{col}{row}'] = value
    saved = book.save()
    audio = f', 녹음 {stt["audio_sec"]}초' if stt.get('audio_sec') is not None else ''
    print(f'#{sheet[f"A{row}"].value} {script}\n'
          f'   STT : {stt.get("text") or stt.get("error")}  ({sec(stt_ms)}초{audio})\n'
          f'   경로: {route or "-"} | {action or "-"}\n'
          f'   판정: {values["L"]}' + ('' if saved else '  (저장 대기)'), flush=True)


def main():
    parser = argparse.ArgumentParser(description='logs/ai/ai_turns_*.jsonl 로그를 엑셀로 자동 기록')
    parser.add_argument('--excel', required=True, type=Path, help='테스트 대본 엑셀')
    parser.add_argument('--log-dir', default=Path('./logs/ai'), type=Path, help='ai_turns_YYYYMMDD.jsonl 이 있는 폴더')
    parser.add_argument('--poll', type=float, default=1.0, help='로그 검사 주기 (초)')
    parser.add_argument('--idle', type=float, default=4.0, help='chat 이 온 뒤 TTS 를 더 기다리는 시간 (초)')
    parser.add_argument('--chat-wait', type=float, default=45.0,
                        help='STT 뒤 chat 을 기다리는 최대 시간 (초). 프론트 잠금 시간(45초)과 같게 둔다')
    parser.add_argument('--slow', type=float, default=6.0, help='지연(L) 판정 기준: STT+chat 합계 (초)')
    args = parser.parse_args()
    if not args.excel.is_file():
        parser.error(f'엑셀 파일이 없습니다: {args.excel}')
    if not args.log_dir.is_dir():
        parser.error(f'로그 폴더가 없습니다: {args.log_dir}')

    output = args.excel.with_name(args.excel.stem + '_자동기록.xlsx')
    book = Workbook(args.excel, output)
    turns_tail = LogTail(args.log_dir, 'ai_turns_????????.jsonl')
    detail_tail = LogTail(args.log_dir, 'ai_turns_????????_detail.jsonl')
    details = {}  # (ts, session_id) -> detail. chat 과 같은 write_turn 호출에서 같은 ts 로 남는다

    print(f'자동 기록 시작 → {output}', flush=True)
    print(f'다음 기록 행: {book.next_row()}. 지금부터 대본 순서대로 말하세요. Ctrl+C 로 종료.', flush=True)

    turn = None  # {'stt', 'chat', 'tts', 'detail', 'opened', 'last'}

    def finish():
        nonlocal turn
        if turn['chat']:
            turn['detail'] = details.pop((turn['chat']['ts'], turn['chat'].get('session_id')), None)
        record_turn(book, turn, args.slow)
        turn = None

    try:
        while True:
            for detail in detail_tail.read_new():
                details[(detail.get('ts'), detail.get('session_id'))] = detail
            now = time.monotonic()
            for record in sorted(turns_tail.read_new(), key=lambda r: r.get('ts', '')):
                kind = record.get('kind')
                if kind == 'stt':
                    if turn:
                        finish()  # 다음 발화가 시작되면 앞 발화는 확정
                    turn = {'stt': record, 'chat': None, 'tts': [], 'detail': None, 'opened': now, 'last': now}
                elif turn is None:
                    continue  # 발화와 상관없는 화면 안내 tts, 조종 창에서 친 chat
                elif kind == 'chat' and turn['chat'] is None and record.get('session_id') == turn['stt'].get('session_id'):
                    turn['chat'], turn['last'] = record, now
                elif kind == 'tts':
                    turn['tts'].append(record)
                    turn['last'] = now
            if turn:
                waited = now - turn['last']
                if turn['stt'].get('error') and waited >= args.idle:
                    finish()  # STT 실패: chat 은 오지 않는다
                elif turn and turn['chat'] and waited >= args.idle:
                    finish()  # chat 과 답 TTS 까지 왔음
                elif turn and now - turn['opened'] >= args.chat_wait:
                    finish()  # chat 이 끝내 안 옴 → 'A: chat 로그 없음'
            time.sleep(args.poll)
    except KeyboardInterrupt:
        if turn:
            finish()
        print('자동 기록 종료', flush=True)


if __name__ == '__main__':
    main()
