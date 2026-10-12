import threading
import time

import cv2
import insightface
import numpy as np
from insightface.app import FaceAnalysis

# Initialize face analysis model.
# Only load detection + recognition: buffalo_l otherwise also runs 2D/3D landmark and
# gender/age models on every face, none of which this script uses.
app = FaceAnalysis(name='buffalo_m', providers=['CPUExecutionProvider'],  # Use 'CUDAExecutionProvider' for GPU  # [AI 수정] 261012
                   allowed_modules=['detection', 'recognition'])
app.prepare(ctx_id=-1, det_size=(640, 640))  # ctx_id=-1 for CPU, 0 for GPU

def get_face_embedding(image_path):
    """Extract face embedding from an image"""
    img = cv2.imread(image_path)
    if img is None:
        raise ValueError(f"Could not read image: {image_path}")

    faces = app.get(img)

    if len(faces) < 1:
        raise ValueError("No faces detected in the image")
    if len(faces) > 1:
        print("Warning: Multiple faces detected. Using first detected face")

    return faces[0].embedding

def compare_faces(emb1, emb2, threshold=0.60): # Adjust this threshold according to your usecase.
    """Compare two embeddings using cosine similarity"""
    similarity = np.dot(emb1, emb2) / (np.linalg.norm(emb1) * np.linalg.norm(emb2))
    return similarity, similarity > threshold


def draw_result(frame, bbox, similarity, is_match):
    """Draw bounding box and similarity label for one face"""
    x1, y1, x2, y2 = bbox.astype(int)
    color = (0, 255, 0) if is_match else (0, 0, 255)  # BGR: green = match, red = no match
    label = f"{'MATCH' if is_match else 'NO MATCH'} {similarity:.2f}"
    cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
    cv2.putText(frame, label, (x1, max(y1 - 10, 20)), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color, 2)

class FaceWorker(threading.Thread):
    """Runs face analysis in the background on the most recent frame only.

    The display loop never waits for inference, and frames that arrive while the
    model is busy are skipped instead of queued, so the video stays live.
    """

    def __init__(self, ref_emb, threshold):
        super().__init__(daemon=True)
        self.ref_emb = ref_emb
        self.threshold = threshold
        self.lock = threading.Lock()
        self.new_frame = threading.Event()
        self.stopped = threading.Event()
        self.frame = None
        self.results = []  # list of (bbox, similarity, is_match)
        self.infer_fps = 0.0

    def submit(self, frame):
        with self.lock:
            self.frame = frame
        self.new_frame.set()

    def latest(self):
        with self.lock:
            return list(self.results), self.infer_fps

    def stop(self):
        self.stopped.set()
        self.new_frame.set()

    def run(self):
        while not self.stopped.is_set():
            self.new_frame.wait()
            self.new_frame.clear()
            with self.lock:
                frame, self.frame = self.frame, None
            if frame is None:
                continue

            start = time.perf_counter()
            results = []
            for face in app.get(frame):
                similarity, is_match = compare_faces(self.ref_emb, face.embedding, self.threshold)
                results.append((face.bbox, similarity, is_match))
            elapsed = time.perf_counter() - start

            with self.lock:
                self.results = results
                self.infer_fps = 1.0 / elapsed if elapsed > 0 else 0.0

def run_webcam(reference_path, camera_index=0, threshold=0.45, det_size=(320, 320)):
    """Compare every face seen by the webcam against the face in reference_path"""
    ref_emb = get_face_embedding(reference_path)
    print(f"Loaded reference face from: {reference_path}")

    # The reference photo is detected at 640 above; webcam faces are close to the
    # camera, so a smaller detector input is enough and much faster.
    app.prepare(ctx_id=-1, det_size=det_size)

    cap = cv2.VideoCapture(camera_index, cv2.CAP_DSHOW)  # CAP_DSHOW opens faster on Windows
    if not cap.isOpened():
        raise RuntimeError(f"Could not open webcam (index {camera_index})")
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # Don't let stale frames pile up in the driver

    worker = FaceWorker(ref_emb, threshold)
    worker.start()

    print("Press 'q' or ESC to quit.")
    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                print("Failed to grab frame")
                break

            worker.submit(frame.copy())

            results, infer_fps = worker.latest()
            for bbox, similarity, is_match in results:
                draw_result(frame, bbox, similarity, is_match)
            cv2.putText(frame, f"inference {infer_fps:.1f} fps", (10, 25),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 0), 2)

            cv2.imshow("InsightFace - Webcam Verification", frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord('q'), 27):
                break
    finally:
        worker.stop()
        worker.join(timeout=2)
        cap.release()
        cv2.destroyAllWindows()

if __name__ == "__main__":
    reference_path = "C:/Users/grego/Pictures/face_image/jiwon/jiwon-front.jpg"

    try:
        run_webcam(reference_path)
    except Exception as e:
        print(f"Error: {str(e)}")
