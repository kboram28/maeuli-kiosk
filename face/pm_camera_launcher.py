"""PM 전달용 카메라 프로그램 실행기 (설치 없는 배포판 전용).
camera_server.py 는 고치지 않고, 그 앞에서 두 가지만 해 준다:
  1) 이 배포판에 같이 들어있는 insightface 모델 파일을, 없으면 내 PC의 기본 위치(~/.insightface)로 복사한다
     (insightface 는 그 경로만 보고, root= 로 바꿔줄 방법이 camera_server.py 쪽에 없다).
  2) 시험(격리) 주소를 카메라 프로그램의 허용 화면 목록에 추가한다 — 운영 주소만 기본으로 허용돼 있어서.
그 다음 camera_server.py 를 그대로 실행한다. PyInstaller 로 이 파일을 묶는다.
"""
import os
import shutil
import sys

TEST_ORIGIN = "http://211.233.192.254:8002"


def _bundle_dir() -> str:
    # onedir 모드: 실행 파일과 같은 폴더. onefile 모드면 sys._MEIPASS(임시 압축 해제 폴더).
    if getattr(sys, "frozen", False):
        return getattr(sys, "_MEIPASS", os.path.dirname(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def _ensure_models() -> None:
    bundled = os.path.join(_bundle_dir(), "insightface_home")
    target = os.path.expanduser("~/.insightface")
    if not os.path.isdir(bundled):
        return   # 개발 중 직접 실행할 때는 모델이 이미 설치돼 있다고 보고 건너뜀
    if os.path.isdir(os.path.join(target, "models", "buffalo_m")):
        return   # 이미 있음 — 다시 복사하지 않음
    print("처음 실행이라 얼굴 인식 모델을 내 PC에 복사합니다 (인터넷 없이, 몇 초~1분 정도 걸려요)...")
    shutil.copytree(bundled, target, dirs_exist_ok=True)
    print("복사 완료.")


def main() -> None:
    os.environ.setdefault("FACE_ALLOWED_ORIGINS", TEST_ORIGIN)
    _ensure_models()

    here = _bundle_dir()
    if here not in sys.path:
        sys.path.insert(0, here)

    import runpy
    runpy.run_module("camera_server", run_name="__main__", alter_sys=True)


if __name__ == "__main__":
    main()
