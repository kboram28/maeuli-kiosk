import os
import sys
import cv2
import torch
from PIL import Image, ImageOps

# adaface modules use top-level imports (`import net`, `from face_alignment import ...`),
# so the adaface folder itself must be on sys.path — before importing them
ADAFACE_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'adaface')  # \face\adaface\pretrained\adaface_ir50_webface4m.ckpt
sys.path.insert(0, ADAFACE_DIR)

# align.py builds MTCNN at import time and get_nets.py loads weights from
# 'mtcnn_pytorch/src/weights/...' relative to cwd, so import it from inside face_alignment
_cwd = os.getcwd()
os.chdir(os.path.join(ADAFACE_DIR, 'face_alignment'))
try:
    from face_alignment.align import mtcnn_model
finally:
    os.chdir(_cwd)
from inference import load_pretrained_model, to_input

REFERENCE_IMAGE = "C:/Users/grego/Pictures/face_image/jiwon/jiwon-front.jpg" 

THRESHOLD = 0.3  # cosine similarity above this counts as the same person
CAMERA_INDEX = 0

device = 'cuda' if torch.cuda.is_available() else 'cpu'
# inference.py uses a checkpoint path relative to the adaface folder
os.chdir(ADAFACE_DIR)
try:
    model = load_pretrained_model('ir50_webface4m').to(device)  # load once at startup
finally:
    os.chdir(_cwd)

@torch.no_grad()
def embed_face(aligned_face):
    feature, _ = model(to_input(aligned_face).to(device))  # already L2-normalized, shape (1, 512)
    return feature[0]

def detect_face(rgb_pil_image):
    """Returns (bbox, aligned 112x112 face) for the most prominent face, or (None, None)."""
    try:
        bboxes, faces = mtcnn_model.align_multi(rgb_pil_image, limit=1)
    except Exception:
        return None, None
    if len(faces) == 0:
        return None, None
    return bboxes[0], faces[0]

def main(reference_path):
    # embed the reference image once
    # apply EXIF orientation so phone photos aren't fed to MTCNN sideways
    _, ref_face = detect_face(ImageOps.exif_transpose(Image.open(reference_path)).convert('RGB'))
    if ref_face is None:
        raise ValueError(f"No face detected in reference image: {reference_path}")
    ref_feature = embed_face(ref_face)

    cap = cv2.VideoCapture(CAMERA_INDEX, cv2.CAP_DSHOW)
    if not cap.isOpened():
        raise RuntimeError("Could not open webcam")

    print("Press 'q' to quit.")
    while True:
        ok, frame = cap.read()
        if not ok:
            break

        rgb = Image.fromarray(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        bbox, face = detect_face(rgb)

        if face is not None:
            score = float(embed_face(face) @ ref_feature)  # cosine similarity, range -1..1
            match = score > THRESHOLD
            color = (0, 200, 0) if match else (0, 0, 255)
            label = f"{'MATCH' if match else 'NO MATCH'} {score:.2f}"
            x1, y1, x2, y2 = [int(v) for v in bbox[:4]]
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            cv2.putText(frame, label, (x1, max(y1 - 10, 20)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)
        else:
            cv2.putText(frame, "No face", (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)

        cv2.imshow("AdaFace webcam", frame)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break

    cap.release()
    cv2.destroyAllWindows()

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else REFERENCE_IMAGE)
