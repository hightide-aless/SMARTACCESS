# face_verification

Lightweight, standalone face verification helper extracted from WALLY project.

Key API (from `face_verification.verifier`):
- `FaceVerifier()` - main class
- `add_user(user_id, name)` - register user metadata
- `add_face_sample(user_id, face_gray)` - add pre-cropped grayscale face
- `train()` - train LBPH recognizer
- `predict(face_gray)` - returns `(user_id_or_None, similarity 0..1)`
- `detect_and_recognize(frame_bgr)` - convenience: returns `(annotated_frame, results)`

Example:

```py
from face_verification import FaceVerifier
fv = FaceVerifier()
fv.add_user(1, 'Alice')
# add samples with fv.add_face_sample(...)
fv.train()
# then use fv.detect_and_recognize(frame)
```

Dependencies: `opencv-contrib-python`, `numpy` (the repository already contains these in `requirements.txt`).
