@echo off
rem 카메라 프로그램 + 프론트(Docker)를 한 창에서 한 번에 띄운다. cmd·PowerShell 어디서든: test-local-dev.bat / .\test-local-dev.bat
rem 끝낼 때는 Ctrl+C. 카메라 프로그램이 남아 있어도 다음 실행 때 먼저 끄고 시작한다.
rem 중간에 끊겨도 실행한 경로가 바뀌지 않게 cd 를 쓰지 않고 절대 경로로 부른다.
setlocal
chcp 65001 >nul
set "ROOT=%~dp0"

rem 카메라 프로그램용 Python. 기본 python 에는 cv2·insightface 가 없어서 face_recognition 환경을 쓴다.
rem 환경 이름이 다르면 이 파일을 고치지 말고 각자 PC에 한 번 등록한다: setx FACE_PYTHON "경로\python.exe"
if not defined FACE_PYTHON set "FACE_PYTHON=%USERPROFILE%\anaconda3\envs\face_recognition\python.exe"
if not exist "%FACE_PYTHON%" (
  echo 카메라 프로그램용 Python 을 찾을 수 없어요: %FACE_PYTHON%
  echo face/requirements.txt 를 설치한 환경의 python 을 한 번 등록해 주세요. 경로는 conda env list 로 확인할 수 있어요.
  echo     setx FACE_PYTHON "경로\python.exe"
  echo 등록한 뒤 터미널을 새로 열고 다시 실행해 주세요.
  exit /b 1
)

rem 지난번에 남은 카메라 프로그램이 포트를 잡고 있으면 끈다
call :kill_camera

rem /b: 새 창 없이 이 창에서 뒤로 돌린다. 같은 창이라 Ctrl+C 가 카메라 프로그램에도 간다.
echo 카메라 연결중입니다.
start "" /b "%FACE_PYTHON%" "%ROOT%face/camera_server.py" %*

rem compose 파일 위치(frontend) 기준으로 .env.docker·빌드 경로를 찾으므로 cd 하지 않아도 된다
echo 프론트를 띄워요. 준비되면 http://localhost:5173 으로 접속하세요. 끝낼 때는 Ctrl+C.
docker compose -f "%ROOT%frontend/compose.dev.yml" up
call :kill_camera
echo 모두 껐어요.
exit /b 0

:kill_camera
for /f "tokens=5" %%p in ('netstat -ano ^| findstr "127.0.0.1:8765" ^| findstr LISTENING') do taskkill /pid %%p /f >nul 2>&1
exit /b 0
