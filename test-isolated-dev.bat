@echo off
rem 시험(격리) 서버 http://211.233.192.254:8002 에서 얼굴 로그인 테스트할 때 쓰는 카메라 프로그램 실행기.
rem test-server-dev.bat(운영 maeuli.kr용)과 같은데, 시험 주소는 카메라 프로그램의 기본 허용 목록(Origin)에
rem 없어서 FACE_ALLOWED_ORIGINS로 추가해 준다. 의존성(face/requirements.txt)도 없으면 알아서 설치한다.
rem 더블클릭하거나 터미널에서: test-isolated-dev.bat
rem 끝낼 때는 이 창에서 Ctrl+C. 카메라 프로그램이 남아 있어도 다음 실행 때 먼저 끄고 시작한다.
setlocal
chcp 65001 >nul
set "ROOT=%~dp0"
set "FACE_ALLOWED_ORIGINS=http://211.233.192.254:8002"

rem 지난번에 남은 카메라 프로그램이 포트를 잡고 있으면 끈다
call :kill_camera

echo 카메라 프로그램에 필요한 것들을 확인합니다 (처음 한 번만 시간이 걸려요)...
python -m pip install -q -r "%ROOT%face\requirements.txt"
if errorlevel 1 (
  echo 설치에 실패했어요. python -m pip install -r face\requirements.txt 를 직접 한번 실행해서 오류를 확인해 주세요.
  exit /b 1
)

echo 카메라 프로그램을 켭니다. 잠시 후 http://211.233.192.254:8002 에서 얼굴 로그인 화면을 열어 주세요.
python "%ROOT%face\camera_server.py"
exit /b 0

:kill_camera
for /f "tokens=5" %%p in ('netstat -ano ^| findstr "127.0.0.1:8765" ^| findstr LISTENING') do taskkill /pid %%p /f >nul 2>&1
exit /b 0
