from flask import Flask, request, jsonify
import os
import requests
from face_utils import compute_face_encoding_from_dataurl, euclidean_distance

app = Flask(__name__)

# URL of the main server that exposes the person lookup endpoint
MAIN_SERVER_URL = os.environ.get('MAIN_SERVER_URL', 'http://localhost:3000')


@app.route('/verify', methods=['POST'])
def verify():
    data = request.get_json(force=True)
    if not data or 'image' not in data or 'cedula' not in data:
        return jsonify({'success': False, 'error': 'Se requiere `image` y `cedula` en JSON.'}), 400

    image = data['image']
    cedula = data['cedula']

    # Compute encoding from provided image
    try:
        probe_encoding = compute_face_encoding_from_dataurl(image)
    except Exception as e:
        return jsonify({'success': False, 'error': 'Error procesando imagen', 'detail': str(e)}), 500

    if probe_encoding is None:
        return jsonify({'success': False, 'error': 'No se detectó rostro en la imagen.'}), 400

    # Fetch person from main server
    try:
        resp = requests.get(f"{MAIN_SERVER_URL}/api/personal/by-cedula?cedula={cedula}")
        p = resp.json()
    except Exception as e:
        return jsonify({'success': False, 'error': 'No se pudo consultar servidor principal', 'detail': str(e)}), 502

    if not p.get('success') or not p.get('row'):
        return jsonify({'success': False, 'error': 'Cédula no encontrada'}), 404

    stored = p['row'].get('face_descriptor')
    if not stored:
        return jsonify({'success': False, 'error': 'No hay descriptor facial registrado para esta cédula'}), 404

    try:
        if isinstance(stored, str):
            import json
            stored_enc = json.loads(stored)
        else:
            stored_enc = stored
    except Exception:
        stored_enc = stored

    dist = euclidean_distance(probe_encoding, stored_enc)
    THRESHOLD = float(os.environ.get('FACE_THRESHOLD', 0.5))
    authorized = dist <= THRESHOLD

    return jsonify({'success': True, 'authorized': authorized, 'distance': dist, 'threshold': THRESHOLD})


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.environ.get('PORT', 5001)))
