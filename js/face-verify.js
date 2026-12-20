// face-verify.js
(function(){
    const apiBaseUrl = window.API_BASE_URL || '/api';
    let modelsLoaded = false;

    async function loadModels() {
        if (modelsLoaded) return;
        const localUri = '/models/face-api';
        const githubRaw = 'https://raw.githubusercontent.com/justadudewhohacks/face-api.js/master/weights/';
        const cdnUri = 'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/weights/';

        async function tryLoad(uri) {
            await faceapi.nets.tinyFaceDetector.loadFromUri(uri);
            await faceapi.nets.faceLandmark68Net.loadFromUri(uri);
            await faceapi.nets.faceRecognitionNet.loadFromUri(uri);
        }

        // Try local first, then GitHub raw, then CDN
        try {
            await tryLoad(localUri);
            console.info('Loaded face-api models from local path:', localUri);
            modelsLoaded = true;
            return;
        } catch (e) {
            console.warn('Local face-api models not found at', localUri, e && e.message);
        }

        try {
            await tryLoad(githubRaw);
            console.info('Loaded face-api models from GitHub raw:', githubRaw);
            modelsLoaded = true;
            return;
        } catch (e) {
            console.warn('Failed to load face-api models from GitHub raw', githubRaw, e && e.message);
        }

        try {
            await tryLoad(cdnUri);
            console.info('Loaded face-api models from CDN:', cdnUri);
            modelsLoaded = true;
            return;
        } catch (e) {
            console.error('Failed to load face-api models from CDN', cdnUri, e && e.message);
            throw new Error('No available face-api.js models (tried local, GitHub raw and CDN)');
        }
    }

    function euclideanDistance(a, b) {
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += (a[i] - b[i]) ** 2;
        return Math.sqrt(sum);
    }

    function createModal() {
        const overlay = document.createElement('div');
        overlay.style.position = 'fixed';
        overlay.style.left = 0; overlay.style.top = 0; overlay.style.right = 0; overlay.style.bottom = 0;
        overlay.style.background = 'rgba(0,0,0,0.6)';
        overlay.style.display = 'flex';
        overlay.style.alignItems = 'center';
        overlay.style.justifyContent = 'center';
        overlay.style.zIndex = 99999;

        const box = document.createElement('div');
        box.style.width = '520px';
        box.style.maxWidth = '94%';
        box.style.background = '#fff';
        box.style.borderRadius = '8px';
        box.style.padding = '12px';
        box.style.boxSizing = 'border-box';

        const title = document.createElement('h3'); title.textContent = 'Verificación biométrica';
        title.style.margin = '4px 0 8px 0';

        const cameraFrame = document.createElement('div');
        cameraFrame.style.position = 'relative';
        cameraFrame.style.width = '100%';
        cameraFrame.style.overflow = 'hidden';

        const video = document.createElement('video'); video.autoplay = true; video.muted = true; video.playsInline = true;
        video.style.width = '100%'; video.style.display = 'block'; video.style.borderRadius = '6px'; video.style.background = '#000';

        const overlayCanvas = document.createElement('canvas');
        overlayCanvas.style.position = 'absolute';
        overlayCanvas.style.top = '0';
        overlayCanvas.style.left = '0';
        overlayCanvas.style.width = '100%';
        overlayCanvas.style.height = '100%';
        overlayCanvas.style.pointerEvents = 'none';
        overlayCanvas.style.zIndex = '2';

        cameraFrame.appendChild(video);
        cameraFrame.appendChild(overlayCanvas);

        const status = document.createElement('p'); status.style.margin = '8px 0'; status.textContent = '';

        const btns = document.createElement('div'); btns.style.display = 'flex'; btns.style.gap = '8px'; btns.style.justifyContent = 'flex-end';
        const captureBtn = document.createElement('button'); captureBtn.type='button'; captureBtn.textContent='Capturar y verificar';
        const registerBtn = document.createElement('button'); registerBtn.type='button'; registerBtn.textContent='Registrar rostro';
        const cancelBtn = document.createElement('button'); cancelBtn.type='button'; cancelBtn.textContent='Cancelar';
        [captureBtn, registerBtn, cancelBtn].forEach(b=>{b.style.padding='8px 10px';});

        btns.appendChild(registerBtn); btns.appendChild(captureBtn); btns.appendChild(cancelBtn);

        box.appendChild(title); box.appendChild(cameraFrame); box.appendChild(status); box.appendChild(btns);
        overlay.appendChild(box);

        return { overlay, video, overlayCanvas, status, captureBtn, registerBtn, cancelBtn };
    }

    async function openCamera(videoEl) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true });
        videoEl.srcObject = stream;
        await videoEl.play();
        return stream;
    }

    function resizeOverlayCanvas(videoEl, canvasEl) {
        const width = videoEl.clientWidth || 640;
        const height = videoEl.clientHeight || 480;
        if (canvasEl.width !== width || canvasEl.height !== height) {
            canvasEl.width = width;
            canvasEl.height = height;
        }
    }

    function clearOverlay(canvasEl) {
        const ctx = canvasEl.getContext('2d');
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    }

    function drawFaceBox(box, canvasEl) {
        const ctx = canvasEl.getContext('2d');
        clearOverlay(canvasEl);
        ctx.strokeStyle = '#ffeb3b';
        ctx.lineWidth = Math.max(3, Math.round(canvasEl.width * 0.008));
        ctx.shadowColor = 'rgba(255, 235, 59, 0.8)';
        ctx.shadowBlur = 14;
        ctx.strokeRect(box.x, box.y, box.width, box.height);
    }

    function setupFaceOverlay(videoEl, canvasEl, statusEl) {
        let stopped = false;
        let running = false;

        async function detectLoop() {
            if (stopped) return;
            resizeOverlayCanvas(videoEl, canvasEl);
            if (!running && videoEl.readyState >= 2) {
                running = true;
                try {
                    const detection = await faceapi.detectSingleFace(videoEl, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).withFaceLandmarks();
                    if (detection && detection.detection && detection.detection.box) {
                        // Only draw the face box here. Do NOT change the status text from
                        // the overlay detector loop to avoid frequent UI flicker.
                        drawFaceBox(detection.detection.box, canvasEl);
                    } else {
                        clearOverlay(canvasEl);
                    }
                } catch (err) {
                    clearOverlay(canvasEl);
                    console.warn('[FaceVerify] face overlay detection failed', err && err.message);
                } finally {
                    running = false;
                }
            }
            requestAnimationFrame(detectLoop);
        }

        return {
            start() { stopped = false; detectLoop(); },
            stop() { stopped = true; clearOverlay(canvasEl); }
        };
    }

    async function captureDescriptorFromVideo(videoEl) {
        const detection = await faceapi.detectSingleFace(videoEl, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
        if (!detection) return null;
        return Array.from(detection.descriptor);
    }

    function distanceBetweenPoints(a, b) {
        return Math.hypot(a.x - b.x, a.y - b.y);
    }

    async function performLivenessCheck(videoEl, statusEl, timeoutMs = 5500) {
        const targetFrames = 12;
        const samples = [];
        let lastCenter = null;
        let lastSize = null;
        let lastNose = null;
        let totalMotion = 0;
        let totalSizeChange = 0;
        let totalLandmarkMotion = 0;
        let confidenceTotal = 0;

        const startTime = performance.now();
        while (performance.now() - startTime < timeoutMs && samples.length < targetFrames) {
            const detection = await faceapi.detectSingleFace(videoEl, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 })).withFaceLandmarks();
            if (!detection) {
                if (statusEl) {
                    statusEl.textContent = 'Aún no se detecta un rostro. Mantenga el rostro visible frente a la cámara.';
                    statusEl.style.color = 'orange';
                }
                await new Promise(resolve => setTimeout(resolve, 160));
                continue;
            }

            const box = detection.detection.box;
            const landmarks = detection.landmarks;
            const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            const size = box.width * box.height;
            const nose = landmarks.positions[30] || center;

            samples.push({ center, size, nose });
            confidenceTotal += Number(detection.detection.score || 0);
            if (lastCenter && lastSize) {
                totalMotion += distanceBetweenPoints(center, lastCenter) / Math.max(box.width, box.height, 1);
                totalSizeChange += Math.abs(size - lastSize) / Math.max(size, lastSize, 1);
                if (lastNose) {
                    totalLandmarkMotion += distanceBetweenPoints(nose, lastNose) / Math.max(box.width, box.height, 1);
                }
            }
            lastCenter = center;
            lastSize = size;
            lastNose = nose;
            if (statusEl) {
                statusEl.textContent = 'Comprobando liveness: mantenga el rostro visible frente a la cámara.';
                statusEl.style.color = 'orange';
            }
            await new Promise(resolve => setTimeout(resolve, 120));
        }

        if (samples.length < 6) {
            return { ok: false, msg: 'No se obtuvo suficiente información del rostro. Intente de nuevo con buena iluminación.' };
        }

        const motionScore = Math.min(1, totalMotion / 0.08);
        const sizeScore = Math.min(1, totalSizeChange / 0.08);
        const landmarkScore = Math.min(1, totalLandmarkMotion / 0.08);
        const confidenceScore = Math.min(1, (confidenceTotal / samples.length - 0.5) / 0.35);
        const temporalScore = (motionScore * 0.45) + (landmarkScore * 0.30) + (sizeScore * 0.10) + (confidenceScore * 0.15);
        const ok = temporalScore >= 0.35 && (motionScore >= 0.12 || landmarkScore >= 0.12);

        if (ok) {
            if (statusEl) {
                statusEl.textContent = 'Liveness detectado: rostro real y en movimiento.';
                statusEl.style.color = 'green';
            }
            return { ok: true };
        }

        return { ok: false, msg: 'No se detectó suficiente variación temporal. Mantenga el rostro visible y vuelva a intentarlo.' };
    }

    async function fetchPersonByCedula(cedula) {
        try {
            const res = await fetch(`/api/personal/by-cedula?cedula=${encodeURIComponent(cedula)}`);
            let j = null;
            try { j = await res.json(); } catch (e) { j = null; }
            if (j && j.success && j.row) return j;
            // Fallback: if the specific endpoint failed or didn't return a row, fetch full list and search
        } catch (e) {
            console.warn('[FaceVerify] /personal/by-cedula fetch failed', e && e.message);
        }
        try {
            const all = await fetch(`${apiBaseUrl}/personal`).then(r => r.json()).catch(() => null);
            if (Array.isArray(all)) {
                const found = all.find(p => (p.cedula || '').toString().trim() === (cedula || '').toString().trim());
                if (found) return { success: true, row: found };
            }
        } catch (e) { console.warn('[FaceVerify] fallback search failed', e && e.message); }
        return { success: false };
    }

    async function createPerson(data) {
        const res = await fetch(`${apiBaseUrl}/personal`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(data) });
        let json = null;
        try { json = await res.json(); } catch (e) { const txt = await res.text(); json = { success: false, error: 'Invalid JSON response', raw: txt }; }
        console.log('[FaceVerify] createPerson', res.status, json, data);
        return Object.assign({ httpStatus: res.status }, json || {});
    }

    async function registerDescriptorForPerson(id, descriptor) {
        const res = await fetch(`/api/personal/${id}/face`, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ descriptor }) });
        let json = null;
        try { json = await res.json(); } catch (e) { const txt = await res.text(); json = { success: false, error: 'Invalid JSON response', raw: txt }; }
        console.log('[FaceVerify] registerDescriptorForPerson', id, res.status, json);
        return Object.assign({ httpStatus: res.status }, json || {});
    }

    // Public function: verifyLeader(cedula, leaderMeta)
    // leaderMeta: { grado?, nombre?, apellidos? }
    async function verifyLeader(cedula, leaderMeta={}) {
        await loadModels();
        const modal = createModal();
        document.body.appendChild(modal.overlay);
        let stream = null;
        let overlayController = null;

        try {
            stream = await openCamera(modal.video);
            overlayController = setupFaceOverlay(modal.video, modal.overlayCanvas, modal.status);
            overlayController.start();
        } catch (e) {
            modal.status.textContent = 'No se pudo acceder a la cámara.'; modal.status.style.color='red';
            return false;
        }

        modal.status.textContent = 'Coloque su rostro frente a la cámara y presione "Capturar y verificar".';

            // load person
            const personResp = await fetchPersonByCedula(cedula);
            const personExists = personResp && personResp.success && personResp.row;
            // determine if registration should be allowed: caller may supply leaderMeta.allowRegister
            // or we disallow if a stored descriptor already exists for this person
            const storedDescriptorExists = personExists && personResp.row && personResp.row.face_descriptor;

        const tryVerify = async () => {
            modal.status.textContent = 'Verificando...';
            const liveness = await performLivenessCheck(modal.video, modal.status);
            if (!liveness.ok) {
                modal.status.textContent = liveness.msg || 'No se detectó un rostro vivo. Intente de nuevo.';
                modal.status.style.color='red';
                return false;
            }
            const descriptor = await captureDescriptorFromVideo(modal.video);
            if (!descriptor) { modal.status.textContent = 'No se detectó rostro. Intente de nuevo.'; modal.status.style.color='red'; return false; }

            if (personExists && personResp.row.face_descriptor) {
                let stored = personResp.row.face_descriptor;
                try {
                    if (typeof stored === 'string') stored = JSON.parse(stored);
                } catch (e) {
                    console.warn('Failed to parse stored face_descriptor', e && e.message);
                }
                if (!Array.isArray(stored)) {
                    modal.status.textContent = 'Descriptor almacenado inválido'; modal.status.style.color='red';
                    return false;
                }
                console.log('[FaceVerify] verify: captured length', descriptor.length, 'stored length', stored.length);
                const dist = euclideanDistance(descriptor, stored);
                console.log('[FaceVerify] distance:', dist);
                const threshold = 0.5; // tuned threshold
                if (dist <= threshold) {
                    modal.status.textContent = 'Rostro verificado'; modal.status.style.color='green';
                    if (stream) stream.getTracks().forEach(t=>t.stop());
                    modal.overlay.remove();
                    return true;
                } else {
                    modal.status.textContent = 'Rostro no coincide'; modal.status.style.color='red';
                    return false;
                }
            } else {
                modal.status.textContent = 'No hay rostro registrado para este Cédula. Use "Registrar rostro".'; modal.status.style.color='orange';
                return false;
            }
        };

        const tryRegister = async () => {
            modal.status.textContent = 'Capturando rostro para registro...';
            const liveness = await performLivenessCheck(modal.video, modal.status);
            if (!liveness.ok) {
                modal.status.textContent = liveness.msg || 'No se detectó un rostro vivo. Intente de nuevo.';
                modal.status.style.color='red';
                return false;
            }
            const descriptor = await captureDescriptorFromVideo(modal.video);
            if (!descriptor) { modal.status.textContent = 'No se detectó rostro. Intente de nuevo.'; modal.status.style.color='red'; return false; }
            if (personExists && personResp.row.id) {
                // If a stored descriptor already exists, do not overwrite it here
                if (personResp.row.face_descriptor) {
                    modal.status.textContent = 'Ya existe un descriptor facial para esta cédula. No se permite sobrescribir.';
                    modal.status.style.color = 'red';
                    return false;
                }
                const r = await registerDescriptorForPerson(personResp.row.id, descriptor);
                if (r && r.success) {
                    modal.status.textContent = 'Rostro registrado para la cédula existente.'; modal.status.style.color='green';
                    return true;
                }
                // Show server error if present
                const errMsg = (r && (r.error || r.message)) ? (r.error || r.message) : (r && r.httpStatus ? `HTTP ${r.httpStatus}` : 'Unknown error');
                modal.status.textContent = 'Error registrando rostro: ' + errMsg;
                modal.status.style.color='red';
                return false;
            } else {
                // create person with minimal data
                // split provided full name into `nombres` and `apellidos` when necessary
                let nombres = (leaderMeta.nombre || '').trim();
                let apellidos = (leaderMeta.apellidos || '').trim();
                if (!apellidos && nombres) {
                    const parts = nombres.split(/\s+/);
                    if (parts.length === 1) {
                        // single token; duplicate into both to satisfy server validation
                        apellidos = parts[0];
                    } else {
                        apellidos = parts.pop();
                        nombres = parts.join(' ');
                    }
                }
                if (!nombres || nombres.length < 2 || !apellidos || apellidos.length < 2) {
                    modal.status.textContent = 'Por favor ingrese nombre y apellido completos antes de registrar.';
                    modal.status.style.color = 'red';
                    return false;
                }
                // Try to augment the payload with any form inputs available on the calling page
                let gradoVal = (leaderMeta.grado || '').trim();
                const elGr = document.getElementById('liderGrado') || document.getElementById('grado');
                if (elGr && (elGr.value || elGr.textContent)) gradoVal = (elGr.value || elGr.textContent || '').trim();

                let direccionVal = '';
                const elDir = document.getElementById('direccion') || document.getElementById('direccionInput');
                if (elDir && (elDir.value || elDir.textContent)) direccionVal = (elDir.value || elDir.textContent || '').trim();

                let categoriaVal = '';
                const elCat = document.getElementById('categoria') || document.getElementById('categoriaInput');
                if (elCat && (elCat.value || elCat.textContent)) categoriaVal = (elCat.value || elCat.textContent || '').trim();

                let categoriaIdVal = null;
                const elCatId = document.getElementById('categoria_id');
                if (elCatId && elCatId.value) {
                    const parsed = parseInt(elCatId.value, 10);
                    if (!isNaN(parsed)) categoriaIdVal = parsed;
                }

                let statusVal = null;
                const elStatus = document.getElementById('status');
                if (elStatus && (elStatus.value || elStatus.textContent)) statusVal = (elStatus.value || elStatus.textContent || '').trim();

                const data = { grado: gradoVal, nombres: nombres, apellidos: apellidos, cedula: cedula, direccion: direccionVal, categoria: categoriaVal, face_descriptor: descriptor };
                // Only include categoria_id and status when present and valid to avoid server validation errors
                if (typeof categoriaIdVal !== 'undefined' && categoriaIdVal !== null) data.categoria_id = categoriaIdVal;
                if (typeof statusVal !== 'undefined' && statusVal !== null && statusVal !== '') data.status = statusVal;
                const r = await createPerson(data);
                if (r && r.success) {
                    modal.status.textContent = 'Persona creada y rostro registrado.'; modal.status.style.color='green';
                    return true;
                }
                const errMsg = (r && (r.error || r.message)) ? (r.error || r.message) : (r && r.errors ? JSON.stringify(r.errors) : (r && r.httpStatus ? `HTTP ${r.httpStatus}` : 'Unknown error'));
                modal.status.textContent = 'Error creando persona: ' + errMsg;
                modal.status.style.color='red';
                return false;
            }
        };

        // otherwise disallow if a stored descriptor already exists for this cedula.
        let allowRegister = true;
        if (typeof leaderMeta !== 'undefined' && leaderMeta && typeof leaderMeta.allowRegister !== 'undefined') {
            allowRegister = !!leaderMeta.allowRegister;
        } else {
            allowRegister = !storedDescriptorExists;
        }
        if (!allowRegister) {
            modal.registerBtn.style.display = 'none';
        } else {
            modal.registerBtn.style.display = '';
        }

        // Wire buttons
        let resolved = false;
        const cleanup = () => {
            if (resolved) return;
            resolved = true;
            try {
                if (overlayController) overlayController.stop();
            } catch (err) {
                console.warn('[FaceVerify] cleanup overlayController.stop failed', err && err.message);
            }
            try {
                if (stream) stream.getTracks().forEach(t => t.stop());
            } catch (err) {
                console.warn('[FaceVerify] cleanup stream stop failed', err && err.message);
            }
            if (modal && modal.overlay && modal.overlay.parentNode) {
                modal.overlay.remove();
            }
        };

        const resultPromise = new Promise((resolve) => {
            modal.captureBtn.addEventListener('click', async () => {
                const ok = await tryVerify();
                if (ok) {
                    cleanup();
                    try { document.dispatchEvent(new CustomEvent('face-verification', { detail: { cedula: cedula, action: 'capturar', success: true } })); } catch (e) {}
                    resolve(true);
                } else {
                    try { document.dispatchEvent(new CustomEvent('face-verification', { detail: { cedula: cedula, action: 'capturar', success: false } })); } catch (e) {}
                }
            });
            modal.registerBtn.addEventListener('click', async () => {
                const ok = await tryRegister();
                if (ok) {
                    cleanup();
                    try { document.dispatchEvent(new CustomEvent('face-verification', { detail: { cedula: cedula, action: 'registrar', success: true } })); } catch (e) {}
                    resolve(true);
                } else {
                    try { document.dispatchEvent(new CustomEvent('face-verification', { detail: { cedula: cedula, action: 'registrar', success: false } })); } catch (e) {}
                }
            });
            modal.cancelBtn.addEventListener('click', () => { cleanup(); resolve(false); });
            modal.overlay.addEventListener('click', (evt) => {
                if (evt.target === modal.overlay) {
                    cleanup();
                    resolve(false);
                }
            });
        });

        const res = await resultPromise;
        return res;
    }

    async function captureFrameAsDataURL(videoEl) {
        const canvas = document.createElement('canvas');
        canvas.width = videoEl.videoWidth || 640;
        canvas.height = videoEl.videoHeight || 480;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/jpeg');
    }

    async function callRemoteAIService(cedula, imageDataUrl, serviceUrl, meta = {}) {
        const svc = serviceUrl || 'http://localhost:5001/verify';
        const payload = { cedula, image: imageDataUrl, meta };
        const response = await fetch(svc, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const json = await response.json().catch(() => null);
        return { httpStatus: response.status, body: json };
    }

    // Server-side verification: posts captured image to an external microservice
    // serviceUrl default expects a Flask app running at http://localhost:5001/verify
    async function verifyLeaderServerSide(cedula, serviceUrl) {
        const svc = serviceUrl || 'http://localhost:5001/verify';
        await loadModels();
        const modal = createModal();
        document.body.appendChild(modal.overlay);
        let stream = null;
        let overlayController = null;
        try {
            stream = await openCamera(modal.video);
            overlayController = setupFaceOverlay(modal.video, modal.overlayCanvas, modal.status);
            overlayController.start();
        } catch (e) {
            modal.status.textContent = 'No se pudo acceder a la cámara.'; modal.status.style.color='red';
            return { ok: false, error: 'camera' };
        }

        modal.status.textContent = 'Coloque su rostro y presione "Capturar y verificar".';

        let resolved = false;
        const cleanup = () => {
            if (resolved) return;
            resolved = true;
            try {
                if (overlayController) overlayController.stop();
            } catch (err) {
                console.warn('[FaceVerify] cleanup overlayController.stop failed', err && err.message);
            }
            try {
                if (stream) stream.getTracks().forEach(t => t.stop());
            } catch (err) {
                console.warn('[FaceVerify] cleanup stream stop failed', err && err.message);
            }
            if (modal && modal.overlay && modal.overlay.parentNode) {
                modal.overlay.remove();
            }
        };

        const resultPromise = new Promise((resolve) => {
            modal.captureBtn.addEventListener('click', async () => {
                modal.status.textContent = 'Verificando que sea una persona real...';
                const liveness = await performLivenessCheck(modal.video, modal.status);
                if (!liveness.ok) {
                    modal.status.textContent = liveness.msg || 'No se detectó un rostro vivo. Intente de nuevo.';
                    modal.status.style.color='red';
                    resolve({ ok: false, error: liveness.msg });
                    return;
                }

                modal.status.textContent = 'Capturando...';
                const dataurl = await captureFrameAsDataURL(modal.video);
                modal.status.textContent = 'Enviando para verificación...';
                try {
                    const r = await fetch(svc, { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ cedula, image: dataurl }) });
                    const j = await r.json();
                    if (j && j.success && j.authorized) {
                        cleanup();
                        modal.status.textContent = 'Rostro verificado (server-side)'; modal.status.style.color='green';
                        resolve({ ok: true, detail: j });
                        return;
                    }
                    modal.status.textContent = j.error || 'No autorizado'; modal.status.style.color='red';
                    resolve({ ok: false, detail: j });
                } catch (err) {
                    modal.status.textContent = 'Error en verificación server-side'; modal.status.style.color='red';
                    resolve({ ok: false, error: err.toString() });
                }
            });
            modal.registerBtn.addEventListener('click', async () => {
                modal.status.textContent = 'Esta función solo verifica. Use el registro local first.';
            });
            modal.cancelBtn.addEventListener('click', () => { cleanup(); resolve({ ok:false }); });
            modal.overlay.addEventListener('click', (evt) => {
                if (evt.target === modal.overlay) {
                    cleanup();
                    resolve({ ok:false });
                }
            });
        });

        const res = await resultPromise;
        return res;
    }

    // Simulated verification: opens modal + camera, then after `delayMs` milliseconds
    // when user clicks capture, it approves visually (dispatches event) and resolves true.
    async function verifyLeaderSimulated(cedula, leaderMeta = {}, delayMs = 4000) {
        await loadModels(); // still load models so modal UI shows correctly, but we won't rely on heavy processing
        const modal = createModal();
        document.body.appendChild(modal.overlay);
        let stream = null;
        let overlayController = null;
        try {
            stream = await openCamera(modal.video);
            overlayController = setupFaceOverlay(modal.video, modal.overlayCanvas, modal.status);
            overlayController.start();
        } catch (e) {
            modal.status.textContent = 'No se pudo acceder a la cámara.'; modal.status.style.color='red';
            return false;
        }

        modal.status.textContent = 'Coloque su rostro frente a la cámara y presione "Capturar y verificar".';

        let resolved = false;
        const cleanup = () => {
            if (resolved) return;
            resolved = true;
            try {
                if (overlayController) overlayController.stop();
            } catch (err) {
                console.warn('[FaceVerify] cleanup overlayController.stop failed', err && err.message);
            }
            try {
                if (stream) stream.getTracks().forEach(t => t.stop());
            } catch (err) {
                console.warn('[FaceVerify] cleanup stream stop failed', err && err.message);
            }
            if (modal && modal.overlay && modal.overlay.parentNode) {
                modal.overlay.remove();
            }
        };

        const resultPromise = new Promise((resolve) => {
            const onCapture = () => {
                modal.status.textContent = 'Verificando...';
                // after delay, dispatch event and close modal
                setTimeout(() => {
                    try { document.dispatchEvent(new CustomEvent('face-verification', { detail: { cedula: cedula, action: 'capturar', success: true } })); } catch (e) {}
                    cleanup();
                    resolve(true);
                }, delayMs);
            };

            modal.captureBtn.addEventListener('click', onCapture, { once: true });
            modal.registerBtn.addEventListener('click', () => {
                // map register to same behavior
                onCapture();
            }, { once: true });
            modal.cancelBtn.addEventListener('click', () => { cleanup(); resolve(false); });
            modal.overlay.addEventListener('click', (evt) => {
                if (evt.target === modal.overlay) {
                    cleanup();
                    resolve(false);
                }
            });
        });

        const res = await resultPromise;
        return res;
    }

    async function verifyLeaderOnlineAI(cedula, serviceUrl, extraMeta = {}) {
        if (!serviceUrl || typeof serviceUrl !== 'string') {
            throw new Error('serviceUrl is required for verifyLeaderOnlineAI');
        }
        return await verifyLeader(cedula, Object.assign({}, extraMeta, { onlineServiceUrl: serviceUrl, initialMode: 'online' }));
    }

    window.FaceVerify = { verifyLeader, verifyLeaderServerSide, verifyLeaderSimulated, verifyLeaderOnlineAI };
})();
