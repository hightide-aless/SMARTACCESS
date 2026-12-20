import os
import cv2
import numpy as np

class FaceVerifier:
    """Standalone face verification utility.

    Usage:
      fv = FaceVerifier()
      fv.add_user(1, 'Alice')
      fv.add_face_sample(1, face_gray_array)
      fv.train()
      user_id, score = fv.predict(face_gray_array)
"""

    def __init__(self, cascade_path=None, resize=(100,100), confidence_threshold=0.6):
        self.resize = resize
        self.confidence_threshold = confidence_threshold
        cascade = cascade_path or (cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
        self.face_cascade = cv2.CascadeClassifier(cascade)
        # LBPH recognizer (from opencv-contrib)
        self.face_recognizer = cv2.face.LBPHFaceRecognizer_create()

        # simple in-memory dataset
        self.faces = []
        self.labels = []
        self.users = {}  # id -> metadata

    def add_user(self, user_id, name=None, metadata=None):
        self.users[user_id] = {"name": name, "meta": metadata}

    def add_face_sample(self, user_id, face_gray):
        """Add a pre-cropped grayscale face image (numpy array).

        The function will resize and normalize the image for training.
        """
        if user_id not in self.users:
            raise ValueError("user_id not registered; call add_user() first")
        if len(face_gray.shape) != 2:
            raise ValueError("face_gray must be a grayscale 2D numpy array")
        face = cv2.resize(face_gray, self.resize)
        face = cv2.equalizeHist(face)
        face = cv2.GaussianBlur(face, (3,3), 0)
        self.faces.append(face)
        self.labels.append(int(user_id))

    def train(self):
        if len(self.faces) == 0:
            raise RuntimeError("No face samples to train on")
        faces_np = np.array(self.faces)
        labels_np = np.array(self.labels, dtype=np.int32)
        self.face_recognizer.train(faces_np, labels_np)

    def predict(self, face_gray):
        """Predict the user id for a pre-cropped grayscale face.

        Returns (user_id or None, similarity_score 0..1)
        """
        if len(self.faces) == 0:
            return None, 0.0
        face = cv2.resize(face_gray, self.resize)
        face = cv2.equalizeHist(face)
        face = cv2.GaussianBlur(face, (3,3), 0)
        try:
            label, confidence = self.face_recognizer.predict(face)
        except Exception:
            return None, 0.0
        # convert LBPH distance-style confidence into similarity
        if confidence < 100:
            similarity = max(0.0, (100.0 - confidence) / 100.0)
        else:
            similarity = 0.0
        if similarity >= self.confidence_threshold and int(label) in self.users:
            return int(label), float(similarity)
        return None, float(similarity)

    def detect_faces(self, frame_gray, scaleFactor=1.1, minNeighbors=5, minSize=(80,80)):
        return self.face_cascade.detectMultiScale(frame_gray, scaleFactor=scaleFactor,
                                                  minNeighbors=minNeighbors, minSize=minSize)

    def detect_and_recognize(self, frame_bgr, annotate=True):
        """Detect faces in a BGR frame and run recognition.

        Returns annotated_frame, results where results is a list of dicts:
          [{'rect':(x,y,w,h), 'user_id':..., 'score':...}, ...]
        """
        frame = frame_bgr.copy()
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        gray = cv2.equalizeHist(gray)
        faces = self.detect_faces(gray)
        results = []
        for (x,y,w,h) in faces:
            padding = 10
            y1 = max(0, y-padding)
            y2 = min(gray.shape[0], y+h+padding)
            x1 = max(0, x-padding)
            x2 = min(gray.shape[1], x+w+padding)
            face_roi = gray[y1:y2, x1:x2]
            if face_roi.shape[0] < 50 or face_roi.shape[1] < 50:
                results.append({'rect':(x,y,w,h), 'user_id':None, 'score':0.0})
                continue
            user_id, score = self.predict(face_roi)
            results.append({'rect':(x,y,w,h), 'user_id':user_id, 'score':score})
            if annotate:
                if user_id is not None:
                    name = self.users.get(user_id, {}).get('name') or str(user_id)
                    color = (0,255,0)
                    cv2.rectangle(frame, (x,y), (x+w,y+h), color, 2)
                    cv2.putText(frame, f"{name} {score*100:.1f}%", (x, y-10), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)
                else:
                    color = (0,0,255)
                    cv2.rectangle(frame, (x,y), (x+w,y+h), color, 2)
                    cv2.putText(frame, f"Unknown {score*100:.1f}%", (x, y-10), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)
        return frame, results

    def save_model(self, model_path, metadata_path=None):
        """Save recognizer model and optional metadata (users, labels)."""
        os.makedirs(os.path.dirname(model_path) or '.', exist_ok=True)
        self.face_recognizer.write(model_path)
        if metadata_path:
            np.savez_compressed(metadata_path, users=self.users, labels=self.labels)

    def load_model(self, model_path, metadata_path=None):
        if not os.path.exists(model_path):
            raise FileNotFoundError(model_path)
        self.face_recognizer.read(model_path)
        if metadata_path and os.path.exists(metadata_path):
            data = np.load(metadata_path, allow_pickle=True)
            self.users = data['users'].item()
            self.labels = data['labels'].tolist()
