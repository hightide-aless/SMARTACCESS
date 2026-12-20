async function initializePage() {
    const backBtn = document.getElementById('backBtn');
    const downloadBtn = document.getElementById('downloadBtn');
    const printBtn = document.getElementById('printBtn');
    const status = document.getElementById('previewStatus');
    const iframe = document.getElementById('pdfFrame');

    backBtn.addEventListener('click', () => { window.location.href = '/html/dashboard.html'; });

    const html = sessionStorage.getItem('pdf_export_html');
    const filename = sessionStorage.getItem('pdf_export_filename') || 'export.pdf';
    const pdfBase64 = sessionStorage.getItem('pdf_base64');
    const pdfMime = sessionStorage.getItem('pdf_mime');
    const previewSource = sessionStorage.getItem('pdf_preview_source');
    const previewCategory = sessionStorage.getItem('pdf_preview_category');
    const previewId = sessionStorage.getItem('pdf_preview_id');
    const apiBase = (window.API_BASE_URL || '').replace(/\/$/, '');

    const blobFromBase64 = () => {
        const binaryString = atob(pdfBase64);
        const uint8Array = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
            uint8Array[i] = binaryString.charCodeAt(i);
        }
        return new Blob([uint8Array], { type: pdfMime });
    };

    const attachBlobActions = (url) => {
        downloadBtn.addEventListener('click', () => {
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
        });
        printBtn.addEventListener('click', () => {
            const w = window.open(url, '_blank');
            if (!w) alert('La ventana de impresión fue bloqueada. Permita popups para este sitio.');
        });
    };

    if (pdfBase64) {
        const url = URL.createObjectURL(blobFromBase64());
        iframe.src = url;
        status.textContent = '';
        attachBlobActions(url);
        return;
    }

    if (previewSource === 'comision' || previewSource === 'permiso') {
        if (!previewId) {
            status.textContent = 'ID de reporte inválido. Regrese al dashboard y vuelva a intentarlo.';
            return;
        }
        status.textContent = 'Cargando PDF...';
        try {
            const endpoint = previewSource === 'comision' ? 'comision' : 'permiso';
            const resp = await fetch((apiBase || '/api') + '/reports/' + endpoint + '/' + encodeURIComponent(previewId) + '.pdf');
            if (!resp.ok) throw new Error('Server preview failed: ' + resp.status);
            const url = URL.createObjectURL(await resp.blob());
            iframe.src = url;
            status.textContent = '';
            attachBlobActions(url);
            return;
        } catch (error) {
            console.warn('Server preview failed; building a local HTML preview instead', error);
            try {
                const type = previewSource === 'comision' ? 'comision' : 'permiso';
                const requestResp = await fetch((apiBase || '/api') + '/requests?type=' + encodeURIComponent(type) + '&limit=1000', { credentials: 'same-origin' });
                const items = requestResp && requestResp.ok ? await requestResp.json().catch(() => []) : [];
                const item = Array.isArray(items) ? items.find(x => String(x.id) === String(previewId)) : null;
                if (!item) {
                    status.textContent = 'No se encontró el elemento para generar la vista previa.';
                    return;
                }
                let details = item.details;
                if (typeof details === 'string') {
                    try { details = JSON.parse(details); } catch (e) { details = {}; }
                }
                const title = item.title || (previewSource === 'comision' ? 'Comisión' : 'Permiso');
                const htmlContent = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{font-size:20px;margin-bottom:8px}p{color:#555}div{margin-bottom:8px}</style></head><body><h1>${title}</h1><p>ID: ${escapeHtml(String(item.id || ''))}</p><div><strong>Solicitante:</strong> ${escapeHtml(item.person_name || (details && details.nombre) || '—')}</div><div><strong>Creado:</strong> ${escapeHtml((item.created_at || '').toString())}</div><div><strong>Motivo:</strong> ${escapeHtml(((details && details.reason) ? String(details.reason) : '') || '—')}</div></body></html>`;
                const container = document.createElement('div');
                container.style.background = '#ffffff';
                container.innerHTML = htmlContent;
                status.textContent = 'Generando vista previa...';
                const opt = { margin: [8, 8, 12, 8], filename, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
                const worker = html2pdf().set(opt).from(container);
                const blobUrl = await worker.get('pdf').output('bloburl');
                iframe.src = blobUrl;
                status.textContent = '';
                downloadBtn.addEventListener('click', async () => {
                    try {
                        const blob = await worker.outputPdf('blob');
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
                        setTimeout(() => URL.revokeObjectURL(url), 15000);
                    } catch (e) { console.error(e); status.textContent = 'Error al descargar PDF'; }
                });
                printBtn.addEventListener('click', async () => {
                    try {
                        const blob = await worker.outputPdf('blob');
                        const url = URL.createObjectURL(blob);
                        const w = window.open(url, '_blank');
                        if (!w) alert('La ventana de impresión fue bloqueada. Permita popups para este sitio.');
                    } catch (e) { console.error(e); status.textContent = 'Error al preparar impresión'; }
                });
            } catch (localError) {
                console.error('Local preview generation failed', localError);
                status.textContent = 'Error al generar la vista previa local.';
            }
        }
    }

    if (previewSource === 'personal') {
        if (!previewCategory) {
            status.textContent = 'Categoría de vista previa inválida. Regrese al dashboard y vuelva a intentarlo.';
            return;
        }
        status.textContent = 'Cargando PDF...';
        try {
            const resp = await fetch('/api/reports/personal', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: 1000, preview: true, category: previewCategory })
            });
            if (!resp.ok) {
                status.textContent = 'No se pudo generar el reporte. Revise la consola para más detalles.';
                console.error('Failed to load personal preview', resp.status);
                return;
            }
            const contentType = (resp.headers.get('content-type') || '').toLowerCase();
            if (!contentType.includes('application/pdf')) {
                const responseText = await resp.text();
                throw new Error(`Expected a PDF but received ${contentType || 'an unknown response'}: ${responseText.slice(0, 300)}`);
            }
            const url = URL.createObjectURL(await resp.blob());
            iframe.src = url;
            status.textContent = '';
            attachBlobActions(url);
            return;
        } catch (error) {
            console.error('Error fetching personal preview', error);
            status.textContent = 'Error al generar la vista previa de personal.';
            return;
        }
    }

    if (!html) {
        status.textContent = 'No se encontraron datos para previsualizar. Regrese al dashboard y vuelva a intentarlo.';
        return;
    }

    const container = document.createElement('div');
    container.style.background = '#ffffff';
    container.innerHTML = html;

    try {
        status.textContent = 'Generando PDF...';
        const opt = { margin: [8, 8, 12, 8], filename, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, useCORS: true }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } };
        const worker = html2pdf().set(opt).from(container);
        const bloburl = await worker.get('pdf').output('bloburl');
        iframe.src = bloburl;
        status.textContent = '';
        let currentBlobUrl = bloburl;

        downloadBtn.addEventListener('click', async () => {
            try {
                status.textContent = 'Preparando descarga...';
                const blob = await worker.outputPdf('blob');
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 15000);
                status.textContent = '';
            } catch (e) { console.error(e); status.textContent = 'Error al descargar PDF'; }
        });

        printBtn.addEventListener('click', async () => {
            try {
                status.textContent = 'Preparando impresión...';
                if (!currentBlobUrl) {
                    const blob = await worker.outputPdf('blob');
                    currentBlobUrl = URL.createObjectURL(blob);
                }
                const w = window.open(currentBlobUrl, '_blank');
                if (!w) alert('La ventana de impresión fue bloqueada. Permita popups para este sitio.');
                status.textContent = '';
            } catch (e) {
                console.error(e);
                status.textContent = 'Error al preparar impresión';
            }
        });
    } catch (err) {
        console.error('Error generating preview', err);
        status.textContent = 'Error generando la vista previa. Revise la consola para más detalles.';
    }
}

document.addEventListener('DOMContentLoaded', () => {
    initializePage();
});
