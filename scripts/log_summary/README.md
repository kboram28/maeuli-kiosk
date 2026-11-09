# 마을이 하루 로그 요약 (6단계)

매일 자정이 지나면 **전날(KST) 로그로 요약 한 장**을 자동으로 만들고, 팀 Discord에 짧게 알립니다.

```
00:10 KST (서버 cron)
  logs/frontend/frontend_YYYYMMDD.jsonl ─┐
  logs/backend/backend_YYYYMMDD.log  ────┼─▶ summarize_logs.py ─┬─▶ logs/daily/daily_YYYYMMDD.md     (요약 한 장)
  git 커밋 기록 (있으면)  ───────────────┘                      ├─▶ logs/daily/timeline_YYYYMMDD.log (하루 전체, 한 줄 형식)
                                                                 └─▶ Discord 팀 채널 (짧은 알림, 선택)
```

- 표준 라이브러리만 씁니다. 서버에 따로 설치할 것이 없습니다 (Python 3.7 이상).
- 로그 파일이 없는 날도 멈추지 않고 "없음"으로 요약합니다.

## 1. 손으로 한 번 실행해 보기 (서버의 `/root/mai`에서)

```bash
python3 scripts/log_summary/summarize_logs.py --date 20261106 --no-discord
cat logs/daily/daily_20261106.md
```

| 옵션 | 뜻 | 기본값 |
|---|---|---|
| `--date YYYYMMDD` | 요약할 날짜 | 어제 (KST) |
| `--logs 폴더` | 로그 폴더 (운영 `logs` / 시험 `logs-test` / 시연 `logs-demo`) | `logs` |
| `--repo 폴더` | 코드 변경을 읽을 git 저장소 | 현재 폴더 |
| `--no-discord` | Discord에 올리지 않기 | 꺼짐 |

## 2. 매일 자동 실행 (cron)

**서버 시간대는 UTC**입니다(BE 답신). 그래서 **KST 00:10 = UTC 15:10**으로 적습니다.

```bash
crontab -e
```

```cron
# 마을이 하루 로그 요약 — 매일 00:10 KST (= 15:10 UTC). 전날 로그를 요약한다
10 15 * * * cd /root/mai && DISCORD_WEBHOOK_URL="(웹훅 주소)" /usr/bin/python3 scripts/log_summary/summarize_logs.py --logs logs >> logs/daily/cron.log 2>&1
# 시험 서버 로그도 요약하려면 (Discord에는 올리지 않음)
12 15 * * * cd /root/mai && /usr/bin/python3 scripts/log_summary/summarize_logs.py --logs logs-test --no-discord >> logs-test/daily/cron.log 2>&1
```

- `which python3`로 python3 위치를 확인하고, 경로가 다르면 바꿔 주세요.
- 처음에는 `logs/daily/` 폴더가 없어서 `cron.log`가 써지지 않을 수 있습니다. `mkdir -p logs/daily logs-test/daily`를 한 번 실행해 주세요.

## 3. Discord 알림 (선택)

1. Discord 팀 채널 → 채널 설정 → 연동 → **웹후크 만들기** → URL 복사
2. 위 cron 줄의 `(웹훅 주소)` 자리에 붙여 넣기
3. **웹훅 주소는 Git에 올리지 않습니다.** 주소를 아는 사람은 누구나 그 채널에 글을 쓸 수 있습니다.

알림 모양:
```
📋 마을이 하루 로그 — 2026-11-06 (금)
이용 세션 1 · 화면 이동 6 · 버튼 4 · API 34
에러 5 · 주의 0 · 느린 요청 1 · 백엔드 5xx 1
많이 난 에러: /api/idle-panel NETWORK(4), js (1)
자세히: logs/daily/daily_20261106.md
```

## 4. 요약에 들어가는 것

| # | 항목 | 내용 |
|---|---|---|
| 1 | 한눈에 | 실제 이용 세션(대기 화면만 본 것 제외), 화면 이동, 버튼, API, 에러, 백엔드 5xx |
| 2 | 시간대별 이용 | 시간마다 화면 이동 + 버튼 수 (글자 막대) |
| 3 | 많이 본 화면 | 방문 수, 체류 중간값, 이동 방식, 자주 다닌 길 |
| 4 | 많이 누른 버튼 | `화면코드_버튼이름` 순위 |
| 5 | API | 경로별 호출·실패율·중간값·느린 5%, 서버 처리 시간 |
| 6 | 에러 목록 | 묶어 보기 + 하나씩 보기 (시각·화면·세션) |
| 7 | 느린 요청 | 3초 이상 걸린 API, 서버 처리 시간과 비교 |
| 8 | 프론트↔백엔드 연결 | `X-Request-Id`로 짝지은 비율, 인터넷 구간 시간 |
| 8-1 | 세션별 흐름 | 많이 이용한 5개 세션을 한 줄 형식으로 (성공한 API 제외) |
| 9 | 오늘의 코드 변경 | 그날 커밋 목록 (서버에 git 기록이 있을 때) |
| 10 | 로그 점검 | 깨진 줄, 도착 지연, 기기 시계, 앱 버전 |

## 5. 알아 둘 것

- **AI 요청 구분:** 11-06 운영 서버에서 AI 요청이 `[BE]`로 잘못 찍힌 버그가 있었습니다(BE 답신). 그래서 `/api/ai/*`, `/api/stt`, `/api/tts`, `/api/audio/*`는 역할 표시와 상관없이 AI로 셉니다.
- **세션 번호**는 앞 8자리만 씁니다. BE `[http]` 줄의 `session=`과 같은 길이입니다.
- **오래된 요약 정리:** 요약은 하루 수십 KB입니다. 지우려면 cron에 한 줄 추가합니다.
  `0 16 * * 0 find /root/mai/logs/daily -name '*_2*' -mtime +90 -delete` (90일 지난 요약 삭제, 매주 일요일)
