"""Example: capture from webcam and run detect+recognize.

Run as: python -m face_verification.example_usage
"""
import cv2
from . import FaceVerifier

def main():
    fv = FaceVerifier()
    # Example: register a dummy user (in real use add samples programmatically)
    fv.add_user(1, 'Demo')

    cap = cv2.VideoCapture(0, cv2.CAP_DSHOW)
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        annotated, results = fv.detect_and_recognize(frame)
        cv2.imshow('Face Verifier - Example', annotated)
        if cv2.waitKey(1) & 0xFF == ord('q'):
            break
    cap.release()
    cv2.destroyAllWindows()

if __name__ == '__main__':
    main()
