@echo off
rem https://maeuli.kr 에서 얼굴 로그인 테스트할 때 쓰는 카메라 프로그램 실행기.
rem 더블클릭하거나 터미널에서: test-face-live.bat
rem 끝낼 때는 이 창에서 Ctrl+C.
setlocal
chcp 65001 >nul
set "ROOT=%~dp0"

echo 카메라 프로그램을 켭니다. 잠시 후 https://maeuli.kr 에서 얼굴 로그인 화면을 열어 주세요.
python "%ROOT%face\camera_server.py"
