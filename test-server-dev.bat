@echo off
rem https://maeuli.kr 에서 얼굴 로그인 테스트할 때 쓰는 카메라 프로그램 실행기.
rem 더블클릭하거나 터미널에서: test-server-dev.bat
rem 끝낼 때는 이 창에서 Ctrl+C. 카메라 프로그램이 남아 있어도 다음 실행 때 먼저 끄고 시작한다.
setlocal
chcp 65001 >nul
set "ROOT=%~dp0"

rem 지난번에 남은 카메라 프로그램이 포트를 잡고 있으면 끈다 (test-local-dev.bat 에서 남은 것 포함)
call :kill_camera

echo 카메라 프로그램을 켭니다. 잠시 후 https://maeuli.kr 에서 얼굴 로그인 화면을 열어 주세요.
python "%ROOT%face\camera_server.py"
exit /b 0

:kill_camera
for /f "tokens=5" %%p in ('netstat -ano ^| findstr "127.0.0.1:8765" ^| findstr LISTENING') do taskkill /pid %%p /f >nul 2>&1
exit /b 0
