import base64
import io
from PIL import Image
import numpy as np
import face_recognition


def dataurl_to_pil(dataurl: str) -> Image.Image:
    if dataurl.startswith('data:'):
        header, b64 = dataurl.split(',', 1)
    else:
        b64 = dataurl
    raw = base64.b64decode(b64)
    return Image.open(io.BytesIO(raw)).convert('RGB')


def pil_to_numpy(img: Image.Image) -> np.ndarray:
    return np.array(img)


def compute_face_encoding_from_dataurl(dataurl: str):
    img = dataurl_to_pil(dataurl)
    arr = pil_to_numpy(img)
    encodings = face_recognition.face_encodings(arr)
    if not encodings:
        return None
    return encodings[0].tolist()


def euclidean_distance(a, b):
    a_np = np.array(a)
    b_np = np.array(b)
    return float(np.linalg.norm(a_np - b_np))
