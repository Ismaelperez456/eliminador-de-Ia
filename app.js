/* =========================================================================
   REGISTRO PWA Y SERVICE WORKER OFICIAL
   ========================================================================= */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
}

let deferredPrompt = null;
const installPwaBtn = document.getElementById('installPwaBtn');
window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferredPrompt = e;
    if (installPwaBtn) installPwaBtn.style.display = 'inline-block';
});
if (installPwaBtn) {
    installPwaBtn.addEventListener('click', async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null;
        installPwaBtn.style.display = 'none';
    });
}

/* =========================================================================
   CAMBIO DE PESTAÑAS ENTRE APARTADO 1, 2 Y 3
   ========================================================================= */
const tabBtns = document.querySelectorAll('.module-tab-btn');
const moduleViews = document.querySelectorAll('.module-view');

function switchModuleTab(targetId) {
    tabBtns.forEach(b => b.classList.toggle('active', b.dataset.target === targetId));
    moduleViews.forEach(v => v.classList.toggle('active', v.id === targetId));
}

tabBtns.forEach(btn => {
    btn.addEventListener('click', () => switchModuleTab(btn.dataset.target));
});

/* =========================================================================
   LÓGICA APARTADO 1: RESTAURADOR Y CLONADOR LOCAL
   ========================================================================= */
const editedInput = document.getElementById('editedInput');
const realInput = document.getElementById('realInput');
const editedCard = document.getElementById('editedCard');
const realCard = document.getElementById('realCard');
const editedStatus = document.getElementById('editedStatus');
const realStatus = document.getElementById('realStatus');
const editorWorkspace = document.getElementById('editorWorkspace');
const alignPanel = document.getElementById('alignPanel');

const displayCanvas = document.getElementById('displayCanvas');
const dCtx = displayCanvas.getContext('2d', { willReadFrequently: true });
const canvasStage = document.getElementById('canvasStage');
const cursorRing = document.getElementById('cursorRing');
const cloneSourceMarker = document.getElementById('cloneSourceMarker');
const cloneHintBanner = document.getElementById('cloneHintBanner');
const cloneHintText = document.getElementById('cloneHintText');
const resetCloneSrcBtn = document.getElementById('resetCloneSrcBtn');

const toolBtns = document.querySelectorAll('.tool-btn[data-mode]');
const activeModeLabel = document.getElementById('activeModeLabel');
const undoBtn = document.getElementById('undoBtn');
const peekOrigBtn = document.getElementById('peekOrigBtn');
const exportPngBtn = document.getElementById('exportPngBtn');
const sendToStudioBtn = document.getElementById('sendToStudioBtn');

const brushSizeInput = document.getElementById('brushSize');
const brushFeatherInput = document.getElementById('brushFeather');
const sizeVal = document.getElementById('sizeVal');
const featherVal = document.getElementById('featherVal');
const colorMatchCheck = document.getElementById('colorMatchCheck');

const offsetXInput = document.getElementById('offsetX');
const offsetYInput = document.getElementById('offsetY');
const scaleRealInput = document.getElementById('scaleReal');
const offsetXVal = document.getElementById('offsetXVal');
const offsetYVal = document.getElementById('offsetYVal');
const scaleVal = document.getElementById('scaleVal');
const resetAlignBtn = document.getElementById('resetAlignBtn');

let editedImg = null;
let realImg = null;
let currentMode = 'restore';
let isDrawing = false;
let isPeeking = false;
let undoStack = [];

let cloneSourcePt = null;
let cloneStrokeStartPt = null;

const baseCanvas = document.createElement('canvas');
const baseCtx = baseCanvas.getContext('2d', { willReadFrequently: true });

const realMatchedCanvas = document.createElement('canvas');
const realMatchedCtx = realMatchedCanvas.getContext('2d', { willReadFrequently: true });

const maskCanvas = document.createElement('canvas');
const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });

const cloneCanvas = document.createElement('canvas');
const cloneCtx = cloneCanvas.getContext('2d', { willReadFrequently: true });

const softenCanvas = document.createElement('canvas');
const softenCtx = softenCanvas.getContext('2d', { willReadFrequently: true });

function loadImageFromFile(file) {
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = e => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.src = e.target.result;
        };
        reader.readAsDataURL(file);
    });
}

editedInput.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    editedImg = await loadImageFromFile(file);
    editedCard.classList.add('loaded');
    editedStatus.textContent = `✓ ${editedImg.width}×${editedImg.height}`;
    initCanvases();
    if (!realImg) setRestoreToolMode('clone');
});

realInput.addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    realImg = await loadImageFromFile(file);
    realCard.classList.add('loaded');
    realStatus.textContent = `✓ ${realImg.width}×${realImg.height}`;
    if (editedImg) {
        prepareRealMatchedLayer();
        alignPanel.style.display = 'block';
        setRestoreToolMode('restore');
        renderComposite();
    }
});

function initCanvases() {
    if (!editedImg) return;
    const w = editedImg.width;
    const h = editedImg.height;

    [displayCanvas, baseCanvas, realMatchedCanvas, maskCanvas, cloneCanvas, softenCanvas].forEach(c => {
        c.width = w;
        c.height = h;
    });

    baseCtx.drawImage(editedImg, 0, 0, w, h);
    maskCtx.clearRect(0, 0, w, h);
    cloneCtx.clearRect(0, 0, w, h);
    softenCtx.clearRect(0, 0, w, h);
    undoStack = [];
    cloneSourcePt = null;
    cloneSourceMarker.style.display = 'none';

    if (realImg) {
        prepareRealMatchedLayer();
        alignPanel.style.display = 'block';
    }

    editorWorkspace.style.display = 'block';
    renderComposite();
}

function computeChannelStats(ctxTarget, w, h) {
    const data = ctxTarget.getImageData(0, 0, w, h).data;
    let rSum = 0, gSum = 0, bSum = 0;
    let rSq = 0, gSq = 0, bSq = 0;
    const step = 16;
    let count = 0;

    for (let i = 0; i < data.length; i += step) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        rSum += r; gSum += g; bSum += b;
        rSq += r * r; gSq += g * g; bSq += b * b;
        count++;
    }

    const rMean = rSum / count;
    const gMean = gSum / count;
    const bMean = bSum / count;

    return {
        rMean, gMean, bMean,
        rStd: Math.sqrt(Math.max(1, rSq / count - rMean * rMean)),
        gStd: Math.sqrt(Math.max(1, gSq / count - gMean * gMean)),
        bStd: Math.sqrt(Math.max(1, bSq / count - bMean * bMean))
    };
}

function prepareRealMatchedLayer() {
    if (!editedImg || !realImg) return;
    const w = baseCanvas.width;
    const h = baseCanvas.height;

    const ox = parseInt(offsetXInput.value, 10);
    const oy = parseInt(offsetYInput.value, 10);
    const sc = parseInt(scaleRealInput.value, 10) / 1000;

    realMatchedCtx.clearRect(0, 0, w, h);
    realMatchedCtx.save();
    realMatchedCtx.translate(w / 2 + ox, h / 2 + oy);
    realMatchedCtx.scale(sc, sc);
    realMatchedCtx.drawImage(realImg, -w / 2, -h / 2, w, h);
    realMatchedCtx.restore();

    if (!colorMatchCheck.checked) return;

    const targetStats = computeChannelStats(baseCtx, w, h);
    const srcStats = computeChannelStats(realMatchedCtx, w, h);

    const imgData = realMatchedCtx.getImageData(0, 0, w, h);
    const d = imgData.data;

    const rRatio = Math.min(1.35, Math.max(0.7, targetStats.rStd / srcStats.rStd));
    const gRatio = Math.min(1.35, Math.max(0.7, targetStats.gStd / srcStats.gStd));
    const bRatio = Math.min(1.35, Math.max(0.7, targetStats.bStd / srcStats.bStd));

    for (let i = 0; i < d.length; i += 4) {
        const nr = (d[i] - srcStats.rMean) * rRatio + targetStats.rMean;
        const ng = (d[i + 1] - srcStats.gMean) * gRatio + targetStats.gMean;
        const nb = (d[i + 2] - srcStats.bMean) * bRatio + targetStats.bMean;

        d[i] = nr < 0 ? 0 : (nr > 255 ? 255 : nr);
        d[i + 1] = ng < 0 ? 0 : (ng > 255 ? 255 : ng);
        d[i + 2] = nb < 0 ? 0 : (nb > 255 ? 255 : nb);
    }

    realMatchedCtx.putImageData(imgData, 0, 0);
}

function renderComposite() {
    if (!editedImg) return;
    const w = baseCanvas.width;
    const h = baseCanvas.height;

    dCtx.clearRect(0, 0, w, h);
    dCtx.drawImage(baseCanvas, 0, 0);

    if (isPeeking) return;

    dCtx.drawImage(cloneCanvas, 0, 0);

    const blurTemp = document.createElement('canvas');
    blurTemp.width = w;
    blurTemp.height = h;
    const bCtx = blurTemp.getContext('2d');
    bCtx.filter = 'blur(2.2px)';
    bCtx.drawImage(baseCanvas, 0, 0);
    bCtx.filter = 'none';
    bCtx.globalCompositeOperation = 'destination-in';
    bCtx.drawImage(softenCanvas, 0, 0);
    dCtx.drawImage(blurTemp, 0, 0);

    if (realImg) {
        const restoreTemp = document.createElement('canvas');
        restoreTemp.width = w;
        restoreTemp.height = h;
        const rCtx = restoreTemp.getContext('2d');
        rCtx.drawImage(realMatchedCanvas, 0, 0);
        rCtx.globalCompositeOperation = 'destination-in';
        rCtx.drawImage(maskCanvas, 0, 0);
        dCtx.drawImage(restoreTemp, 0, 0);
    }
}

function saveUndoSnapshot() {
    if (undoStack.length >= 12) undoStack.shift();
    undoStack.push({
        mask: maskCtx.getImageData(0, 0, maskCanvas.width, maskCanvas.height),
        clone: cloneCtx.getImageData(0, 0, cloneCanvas.width, cloneCanvas.height),
        soften: softenCtx.getImageData(0, 0, softenCanvas.width, softenCanvas.height)
    });
}

undoBtn.addEventListener('click', () => {
    if (!undoStack.length) return;
    const prev = undoStack.pop();
    maskCtx.putImageData(prev.mask, 0, 0);
    cloneCtx.putImageData(prev.clone, 0, 0);
    softenCtx.putImageData(prev.soften, 0, 0);
    renderComposite();
});

function paintCloneStampAt(dstX, dstY) {
    if (!cloneSourcePt || !cloneStrokeStartPt) return;
    const radius = parseInt(brushSizeInput.value, 10) * (baseCanvas.width / displayCanvas.getBoundingClientRect().width);
    const feather = parseInt(brushFeatherInput.value, 10) / 100;
    const innerRadius = Math.max(1, radius * (1 - feather));

    const dx = dstX - cloneStrokeStartPt.x;
    const dy = dstY - cloneStrokeStartPt.y;
    const srcX = cloneSourcePt.x + dx;
    const srcY = cloneSourcePt.y + dy;

    const patchSize = Math.ceil(radius * 2 + 4);
    const patchCanvas = document.createElement('canvas');
    patchCanvas.width = patchSize;
    patchCanvas.height = patchSize;
    const pCtx = patchCanvas.getContext('2d');

    const half = patchSize / 2;
    pCtx.drawImage(baseCanvas, srcX - half, srcY - half, patchSize, patchSize, 0, 0, patchSize, patchSize);

    pCtx.globalCompositeOperation = 'destination-in';
    const grad = pCtx.createRadialGradient(half, half, innerRadius, half, half, radius);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.94)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    pCtx.fillStyle = grad;
    pCtx.fillRect(0, 0, patchSize, patchSize);

    cloneCtx.drawImage(patchCanvas, dstX - half, dstY - half);
    renderComposite();
}

function paintAt(canvasX, canvasY) {
    if (currentMode === 'clone') {
        paintCloneStampAt(canvasX, canvasY);
        return;
    }

    const radius = parseInt(brushSizeInput.value, 10) * (baseCanvas.width / displayCanvas.getBoundingClientRect().width);
    const feather = parseInt(brushFeatherInput.value, 10) / 100;
    const innerRadius = Math.max(1, radius * (1 - feather));

    if (currentMode === 'erase') {
        [maskCtx, cloneCtx, softenCtx].forEach(cTarget => {
            cTarget.save();
            cTarget.globalCompositeOperation = 'destination-out';
            const g = cTarget.createRadialGradient(canvasX, canvasY, innerRadius, canvasX, canvasY, radius);
            g.addColorStop(0, 'rgba(0,0,0,1)');
            g.addColorStop(1, 'rgba(0,0,0,0)');
            cTarget.fillStyle = g;
            cTarget.beginPath();
            cTarget.arc(canvasX, canvasY, radius, 0, Math.PI * 2);
            cTarget.fill();
            cTarget.restore();
        });
        renderComposite();
        return;
    }

    const targetCtx = currentMode === 'soften' ? softenCtx : maskCtx;
    targetCtx.save();
    targetCtx.globalCompositeOperation = 'source-over';
    const grad = targetCtx.createRadialGradient(canvasX, canvasY, innerRadius, canvasX, canvasY, radius);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    targetCtx.fillStyle = grad;
    targetCtx.beginPath();
    targetCtx.arc(canvasX, canvasY, radius, 0, Math.PI * 2);
    targetCtx.fill();
    targetCtx.restore();

    renderComposite();
}

function getCanvasCoords(clientX, clientY) {
    const rect = displayCanvas.getBoundingClientRect();
    const stageRect = canvasStage.getBoundingClientRect();
    const scaleX = displayCanvas.width / rect.width;
    const scaleY = displayCanvas.height / rect.height;
    return {
        x: (clientX - rect.left) * scaleX,
        y: (clientY - rect.top) * scaleY,
        clientRelX: clientX - stageRect.left,
        clientRelY: clientY - stageRect.top
    };
}

function updateCursorRing(relX, relY) {
    const size = parseInt(brushSizeInput.value, 10) * 2;
    cursorRing.style.width = `${size}px`;
    cursorRing.style.height = `${size}px`;
    cursorRing.style.left = `${relX}px`;
    cursorRing.style.top = `${relY}px`;
    cursorRing.style.display = 'block';
}

displayCanvas.addEventListener('pointerdown', e => {
    if (!editedImg) return;
    const pt = getCanvasCoords(e.clientX, e.clientY);

    if (currentMode === 'restore' && !realImg) {
        alert('Para "Restaurar Real" carga la "2. Foto Real Base", o usa "Clonar Textura" si solo tienes una foto.');
        return;
    }

    if (currentMode === 'clone' && !cloneSourcePt) {
        cloneSourcePt = { x: pt.x, y: pt.y };
        cloneSourceMarker.style.left = `${pt.clientRelX}px`;
        cloneSourceMarker.style.top = `${pt.clientRelY}px`;
        cloneSourceMarker.style.display = 'flex';
        cloneHintText.textContent = 'Origen fijado (+). Ahora arrastra sobre el defecto para clonarlo.';
        return;
    }

    if (currentMode === 'clone') {
        cloneStrokeStartPt = { x: pt.x, y: pt.y };
    }

    isDrawing = true;
    saveUndoSnapshot();
    updateCursorRing(pt.clientRelX, pt.clientRelY);
    paintAt(pt.x, pt.y);
});

window.addEventListener('pointermove', e => {
    if (!isDrawing) return;
    const pt = getCanvasCoords(e.clientX, e.clientY);
    updateCursorRing(pt.clientRelX, pt.clientRelY);
    paintAt(pt.x, pt.y);
});

window.addEventListener('pointerup', () => {
    isDrawing = false;
    cursorRing.style.display = 'none';
});

resetCloneSrcBtn.addEventListener('click', () => {
    cloneSourcePt = null;
    cloneSourceMarker.style.display = 'none';
    cloneHintText.textContent = '1° Toca una zona limpia para fijar el punto origen (+) y 2° pinta sobre el defecto.';
});

function setRestoreToolMode(mode) {
    currentMode = mode;
    toolBtns.forEach(b => b.classList.toggle('active', b.dataset.mode === currentMode));
    cloneHintBanner.style.display = currentMode === 'clone' ? 'flex' : 'none';
    if (currentMode !== 'clone') {
        cloneSourceMarker.style.display = 'none';
    } else if (cloneSourcePt) {
        cloneSourceMarker.style.display = 'flex';
    }

    if (currentMode === 'restore') activeModeLabel.textContent = 'Restaurando píxeles reales';
    if (currentMode === 'clone') activeModeLabel.textContent = 'Clonando textura de la misma foto';
    if (currentMode === 'soften') activeModeLabel.textContent = 'Suavizando bordes artificiales';
    if (currentMode === 'erase') activeModeLabel.textContent = 'Borrando trazos aplicados';
}

toolBtns.forEach(btn => btn.addEventListener('click', () => setRestoreToolMode(btn.dataset.mode)));
brushSizeInput.addEventListener('input', () => { sizeVal.textContent = brushSizeInput.value + ' px'; });
brushFeatherInput.addEventListener('input', () => { featherVal.textContent = brushFeatherInput.value + '%'; });

[offsetXInput, offsetYInput, scaleRealInput, colorMatchCheck].forEach(el => {
    el.addEventListener('input', () => {
        offsetXVal.textContent = offsetXInput.value + ' px';
        offsetYVal.textContent = offsetYInput.value + ' px';
        scaleVal.textContent = (parseInt(scaleRealInput.value, 10) / 10).toFixed(1) + '%';
        prepareRealMatchedLayer();
        renderComposite();
    });
});

resetAlignBtn.addEventListener('click', () => {
    offsetXInput.value = 0;
    offsetYInput.value = 0;
    scaleRealInput.value = 1000;
    offsetXVal.textContent = '0 px';
    offsetYVal.textContent = '0 px';
    scaleVal.textContent = '100.0%';
    prepareRealMatchedLayer();
    renderComposite();
});

['mousedown', 'touchstart'].forEach(evt => {
    peekOrigBtn.addEventListener(evt, e => {
        e.preventDefault();
        isPeeking = true;
        peekOrigBtn.classList.add('active');
        renderComposite();
    }, { passive: false });
});

['mouseup', 'mouseleave', 'touchend'].forEach(evt => {
    peekOrigBtn.addEventListener(evt, () => {
        isPeeking = false;
        peekOrigBtn.classList.remove('active');
        renderComposite();
    });
});

exportPngBtn.addEventListener('click', () => {
    if (!editedImg) return;
    isPeeking = false;
    renderComposite();
    displayCanvas.toBlob(blob => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Base_Limpia_${Date.now()}.png`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
    }, 'image/png');
});

sendToStudioBtn.addEventListener('click', () => {
    if (!editedImg) return;
    isPeeking = false;
    renderComposite();
    displayCanvas.toBlob(blob => {
        const restoredFile = new File([blob], `Restaurada_${Date.now()}.png`, { type: 'image/png' });
        switchModuleTab('viewStudio');
        handleFiles([restoredFile]);
    }, 'image/png');
});

/* =========================================================================
   LÓGICA APARTADO 2: PROVISUAL OPTICAL STUDIO 2.2 (RAW/DNG + PROYECTOS + LOTES)
   ========================================================================= */
const dropZone = document.getElementById('dropZone');
const projectQuickBar = document.getElementById('projectQuickBar');
const loadProjectInput = document.getElementById('loadProjectInput');
const loadProjectInput2 = document.getElementById('loadProjectInput2');
const saveProjectBtn = document.getElementById('saveProjectBtn');
const exportProjectBtn2 = document.getElementById('exportProjectBtn2');
const applyBatchAllBtn = document.getElementById('applyBatchAllBtn');

const imageInput = document.getElementById('imageInput');
const processingOverlay = document.getElementById('processingOverlay');
const processingTitle = document.getElementById('processingTitle');
const workerProgressText = document.getElementById('workerProgressText');
const workspace = document.getElementById('workspace');
const changePhotoBtn = document.getElementById('changePhotoBtn');
const toggleAuditBtn = document.getElementById('toggleAuditBtn');
const toggleDiagBtn = document.getElementById('toggleDiagBtn');
const auditPanel = document.getElementById('auditPanel');
const diagPanel = document.getElementById('diagPanel');
const auditBeforeList = document.getElementById('auditBeforeList');
const auditAfterList = document.getElementById('auditAfterList');

const diagLumVal = document.getElementById('diagLumVal');
const diagHiVal = document.getElementById('diagHiVal');
const diagShadVal = document.getElementById('diagShadVal');
const diagNoiseVal = document.getElementById('diagNoiseVal');
const workerRenderTimeTag = document.getElementById('workerRenderTimeTag');

const batchBar = document.getElementById('batchBar');
const batchCountLabel = document.getElementById('batchCountLabel');
const batchThumbs = document.getElementById('batchThumbs');

const fileMetaInfo = document.getElementById('fileMetaInfo');
const autoResTag = document.getElementById('autoResTag');
const origResTag = document.getElementById('origResTag');
const resDecisionHint = document.getElementById('resDecisionHint');
const autoOpticsTag = document.getElementById('autoOpticsTag');
const opticsDecisionHint = document.getElementById('opticsDecisionHint');
const afterBadge = document.getElementById('afterBadge');
const downloadBtnText = document.getElementById('downloadBtnText');
const zipBtnText = document.getElementById('zipBtnText');
const hudLensSpec = document.getElementById('hudLensSpec');

const exifModeBadge = document.getElementById('exifModeBadge');
const exifLensTag = document.getElementById('exifLensTag');
const exifIsoTag = document.getElementById('exifIsoTag');
const exifShutterTag = document.getElementById('exifShutterTag');
const exifResTag = document.getElementById('exifResTag');
const exifAwbTag = document.getElementById('exifAwbTag');
const histCanvas = document.getElementById('histCanvas');
const histCtx = histCanvas.getContext('2d');

const beforeImg = document.getElementById('beforeImg');
const afterImg = document.getElementById('afterImg');
const beforeOverlay = document.getElementById('beforeOverlay');
const sliderLine = document.getElementById('sliderLine');
const compareWrapper = document.getElementById('compareWrapper');
const zoomModeBtns = document.querySelectorAll('.zoom-mode-btn');
const holdOrigBtn = document.getElementById('holdOrigBtn');

const profilesToggle = document.getElementById('profilesToggle');
const profilesPanel = document.getElementById('profilesPanel');
const profilesArrow = document.getElementById('profilesArrow');
const customProfileName = document.getElementById('customProfileName');
const saveProfileBtn = document.getElementById('saveProfileBtn');
const savedProfilesList = document.getElementById('savedProfilesList');
const historyList = document.getElementById('historyList');
const historyCountHint = document.getElementById('historyCountHint');

const metaToggle = document.getElementById('metaToggle');
const metaPanel = document.getElementById('metaPanel');
const metaArrow = document.getElementById('metaArrow');
const exifPolicySelect = document.getElementById('exifPolicySelect');
const exifDateTimeInput = document.getElementById('exifDateTimeInput');
const gpsPresetSelect = document.getElementById('gpsPresetSelect');
const customGpsBox = document.getElementById('customGpsBox');
const customLatInput = document.getElementById('customLatInput');
const customLonInput = document.getElementById('customLonInput');
const customAltInput = document.getElementById('customAltInput');

const manualToggle = document.getElementById('manualToggle');
const manualControls = document.getElementById('manualControls');
const toggleArrow = document.getElementById('toggleArrow');

const dofSlider = document.getElementById('dofSlider');
const tempSlider = document.getElementById('tempSlider');
const skinSlider = document.getElementById('skinSlider');
const grainSlider = document.getElementById('grainSlider');
const sharpSlider = document.getElementById('sharpSlider');
const hdrSlider = document.getElementById('hdrSlider');
const dofVal = document.getElementById('dofVal');
const tempVal = document.getElementById('tempVal');
const skinVal = document.getElementById('skinVal');
const grainVal = document.getElementById('grainVal');
const sharpVal = document.getElementById('sharpVal');
const hdrVal = document.getElementById('hdrVal');

const downloadBtn = document.getElementById('downloadBtn');
const copyClipBtn = document.getElementById('copyClipBtn');
const copyClipText = document.getElementById('copyClipText');
const downloadZipBtn = document.getElementById('downloadZipBtn');
const shareBtn = document.getElementById('shareBtn');

const lensBtns = document.querySelectorAll('.lens-pill-btn');
const presetBtns = document.querySelectorAll('.preset-btn');
const resBtns = document.querySelectorAll('.res-btn');

const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

let batchItems = [];
let activeIndex = 0;
let currentPreviewUrl = null;
let currentResolution = 'auto';
let currentLensKey = 'wide';
let currentPresetKey = 'direct';
let currentExifParams = { iso: 160, shutterDenom: 100 };
let renderTimeout = null;
let currentZoomMode = 'fit';
let sessionHistory = [];

const STORAGE_PROFILES_KEY = 'provisual_custom_profiles_v2';

function getSavedProfiles() {
    try {
        return JSON.parse(localStorage.getItem(STORAGE_PROFILES_KEY) || '[]');
    } catch (_) {
        return [];
    }
}

function renderSavedProfiles() {
    const profiles = getSavedProfiles();
    savedProfilesList.innerHTML = '';
    if (!profiles.length) {
        savedProfilesList.innerHTML = '<span style="font-size:0.72rem; color:#64748b;">No hay perfiles guardados aún.</span>';
        return;
    }

    profiles.forEach((prof, idx) => {
        const chip = document.createElement('div');
        chip.className = 'profile-chip';
        chip.innerHTML = `<span>${prof.name} (${prof.lens})</span><button title="Eliminar">×</button>`;
        chip.querySelector('span').addEventListener('click', () => {
            currentLensKey = prof.lens;
            lensBtns.forEach(b => b.classList.toggle('active', b.dataset.lens === currentLensKey));
            dofSlider.value = prof.dof;
            tempSlider.value = prof.temp;
            skinSlider.value = prof.skin;
            grainSlider.value = prof.grain;
            sharpSlider.value = prof.sharp;
            hdrSlider.value = prof.hdr;
            currentPresetKey = 'custom';
            presetBtns.forEach(b => b.classList.remove('active'));
            updateLabels();
            scheduleProcess(true);
        });
        chip.querySelector('button').addEventListener('click', e => {
            e.stopPropagation();
            const updated = getSavedProfiles().filter((_, i) => i !== idx);
            localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(updated));
            renderSavedProfiles();
        });
        savedProfilesList.appendChild(chip);
    });
}

saveProfileBtn.addEventListener('click', () => {
    const name = customProfileName.value.trim() || `Perfil ${getSavedProfiles().length + 1}`;
    const list = getSavedProfiles();
    list.push({
        name,
        lens: currentLensKey,
        dof: parseInt(dofSlider.value, 10),
        temp: parseInt(tempSlider.value, 10),
        skin: parseInt(skinSlider.value, 10),
        grain: parseInt(grainSlider.value, 10),
        sharp: parseInt(sharpSlider.value, 10),
        hdr: parseInt(hdrSlider.value, 10)
    });
    localStorage.setItem(STORAGE_PROFILES_KEY, JSON.stringify(list));
    customProfileName.value = '';
    renderSavedProfiles();
});

renderSavedProfiles();

function exportCurrentProjectFile() {
    const activeItem = batchItems[activeIndex];
    if (!activeItem) return;

    const projectPayload = {
        version: '2.2',
        savedAt: new Date().toISOString(),
        fileName: activeItem.fileName,
        imageDataUrl: activeItem.dataUrl,
        auditLogs: activeItem.auditLogs,
        sensorSeed: activeItem.sensorSeed,
        settings: {
            resolution: currentResolution,
            lens: currentLensKey,
            preset: currentPresetKey,
            exifPolicy: exifPolicySelect.value,
            dateTime: exifDateTimeInput.value,
            gpsPreset: gpsPresetSelect.value,
            dof: dofSlider.value,
            temp: tempSlider.value,
            skin: skinSlider.value,
            grain: grainSlider.value,
            sharp: sharpSlider.value,
            hdr: hdrSlider.value
        },
        history: sessionHistory
    };

    const blob = new Blob([JSON.stringify(projectPayload)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Proyecto_S26_${Date.now()}.s26proj`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 150);
}

async function importProjectFile(file) {
    if (!file) return;
    try {
        const text = await file.text();
        const proj = JSON.parse(text);
        if (!proj.imageDataUrl || !proj.settings) {
            alert('El archivo de proyecto no es válido.');
            return;
        }

        const img = await new Promise(res => {
            const im = new Image();
            im.onload = () => res(im);
            im.src = proj.imageDataUrl;
        });

        currentResolution = proj.settings.resolution || 'auto';
        currentLensKey = proj.settings.lens || 'wide';
        currentPresetKey = proj.settings.preset || 'custom';
        exifPolicySelect.value = proj.settings.exifPolicy || 'transparent';
        if (proj.settings.dateTime) exifDateTimeInput.value = proj.settings.dateTime;
        gpsPresetSelect.value = proj.settings.gpsPreset || 'none';

        dofSlider.value = proj.settings.dof;
        tempSlider.value = proj.settings.temp;
        skinSlider.value = proj.settings.skin;
        grainSlider.value = proj.settings.grain;
        sharpSlider.value = proj.settings.sharp;
        hdrSlider.value = proj.settings.hdr;
        updateLabels();

        lensBtns.forEach(b => b.classList.toggle('active', b.dataset.lens === currentLensKey));
        resBtns.forEach(b => b.classList.toggle('active', b.dataset.res === currentResolution));
        presetBtns.forEach(b => b.classList.toggle('active', b.dataset.preset === currentPresetKey));

        sessionHistory = Array.isArray(proj.history) ? proj.history : [];
        renderHistoryList();

        batchItems = [{
            file: null,
            img,
            dataUrl: proj.imageDataUrl,
            auditLogs: proj.auditLogs || ['Proyecto restaurado (.s26proj)'],
            originalBuffer: null,
            outputBlob: null,
            fileName: proj.fileName || formatSamsungFileName(getSelectedDateObject(), 0, 'jpg'),
            sensorSeed: proj.sensorSeed || 1337
        }];

        activeIndex = 0;
        dropZone.style.display = 'none';
        projectQuickBar.style.display = 'none';
        renderBatchStrip();
        await selectBatchItem(0);
        workspace.style.display = 'block';
        updateCompareSlider(50);
    } catch (err) {
        alert('No se pudo leer el archivo de proyecto.');
    }
}

saveProjectBtn.addEventListener('click', exportCurrentProjectFile);
exportProjectBtn2.addEventListener('click', exportCurrentProjectFile);
loadProjectInput.addEventListener('change', e => importProjectFile(e.target.files[0]));
loadProjectInput2.addEventListener('change', e => importProjectFile(e.target.files[0]));

function pushHistoryState(label) {
    const snap = {
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        label,
        lens: currentLensKey,
        res: currentResolution,
        dof: dofSlider.value,
        temp: tempSlider.value,
        skin: skinSlider.value,
        grain: grainSlider.value,
        sharp: sharpSlider.value,
        hdr: hdrSlider.value
    };
    sessionHistory.unshift(snap);
    if (sessionHistory.length > 10) sessionHistory.pop();
    renderHistoryList();
}

function renderHistoryList() {
    historyCountHint.textContent = `${sessionHistory.length} estados`;
    historyList.innerHTML = '';
    sessionHistory.forEach(entry => {
        const btn = document.createElement('button');
        btn.className = 'history-chip';
        btn.textContent = `${entry.time} · ${entry.label}`;
        btn.addEventListener('click', () => {
            currentLensKey = entry.lens;
            currentResolution = entry.res;
            lensBtns.forEach(b => b.classList.toggle('active', b.dataset.lens === currentLensKey));
            resBtns.forEach(b => b.classList.toggle('active', b.dataset.res === currentResolution));
            dofSlider.value = entry.dof;
            tempSlider.value = entry.temp;
            skinSlider.value = entry.skin;
            grainSlider.value = entry.grain;
            sharpSlider.value = entry.sharp;
            hdrSlider.value = entry.hdr;
            updateLabels();
            if (batchItems[activeIndex]) processSingleItem(batchItems[activeIndex], true, false);
        });
        historyList.appendChild(btn);
    });
}

function getActiveGpsConfig() {
    const key = gpsPresetSelect.value;
    if (key === 'none') return null;
    if (key === 'custom') {
        const lat = parseFloat(String(customLatInput.value).replace(',', '.'));
        const lon = parseFloat(String(customLonInput.value).replace(',', '.'));
        const altRaw = parseFloat(String(customAltInput.value).replace(',', '.'));
        if (!isFinite(lat) || !isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
        return { name: 'Personalizada', lat, lon, alt: isFinite(altRaw) && altRaw >= 0 ? Math.round(altRaw) : 100 };
    }
    return S26Engine.gpsLocations[key] || null;
}

function setNowDateTimeInput() {
    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    exifDateTimeInput.value = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}
setNowDateTimeInput();

function getSelectedDateObject() {
    if (!exifDateTimeInput.value) return new Date();
    const d = new Date(exifDateTimeInput.value);
    return isNaN(d.getTime()) ? new Date() : d;
}

function formatSamsungFileName(dateObj, indexOffset = 0, ext = 'jpg') {
    const d = new Date(dateObj.getTime() + indexOffset * 2000);
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;
}

function drawHistogram(imageData) {
    const d = imageData.data;
    const rHist = new Uint32Array(64);
    const gHist = new Uint32Array(64);
    const bHist = new Uint32Array(64);

    for (let i = 0; i < d.length; i += 16) {
        rHist[d[i] >> 2]++;
        gHist[d[i + 1] >> 2]++;
        bHist[d[i + 2] >> 2]++;
    }

    let maxVal = 1;
    for (let i = 1; i < 63; i++) {
        if (rHist[i] > maxVal) maxVal = rHist[i];
        if (gHist[i] > maxVal) maxVal = gHist[i];
        if (bHist[i] > maxVal) maxVal = bHist[i];
    }

    const cw = histCanvas.width;
    const ch = histCanvas.height;
    histCtx.clearRect(0, 0, cw, ch);
    histCtx.globalCompositeOperation = 'lighter';

    const channels = [
        { arr: rHist, color: 'rgba(248, 113, 113, 0.7)' },
        { arr: gHist, color: 'rgba(52, 211, 153, 0.7)' },
        { arr: bHist, color: 'rgba(56, 189, 248, 0.7)' }
    ];

    for (const chObj of channels) {
        histCtx.fillStyle = chObj.color;
        histCtx.beginPath();
        histCtx.moveTo(0, ch);
        for (let i = 0; i < 64; i++) {
            const x = (i / 63) * cw;
            const norm = Math.min(1, chObj.arr[i] / maxVal);
            const y = ch - norm * (ch - 3);
            histCtx.lineTo(x, y);
        }
        histCtx.lineTo(cw, ch);
        histCtx.closePath();
        histCtx.fill();
    }
    histCtx.globalCompositeOperation = 'source-over';
}

['dragenter', 'dragover'].forEach(evt => {
    dropZone.addEventListener(evt, e => { e.preventDefault(); dropZone.classList.add('dragover'); });
});
['dragleave', 'drop'].forEach(evt => {
    dropZone.addEventListener(evt, e => { e.preventDefault(); dropZone.classList.remove('dragover'); });
});

dropZone.addEventListener('drop', e => {
    const files = Array.from(e.dataTransfer.files);
    if (files.length) handleFiles(files);
});

imageInput.addEventListener('change', e => {
    const files = Array.from(e.target.files);
    if (files.length) handleFiles(files);
});

window.addEventListener('paste', e => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedFiles = [];
    for (const item of items) {
        if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) pastedFiles.push(file);
        }
    }
    if (pastedFiles.length) {
        switchModuleTab('viewStudio');
        handleFiles(pastedFiles);
    }
});

changePhotoBtn.addEventListener('click', () => imageInput.click());

toggleAuditBtn.addEventListener('click', () => {
    const open = auditPanel.classList.toggle('open');
    toggleAuditBtn.classList.toggle('audit-active', open);
});

toggleDiagBtn.addEventListener('click', () => {
    const open = diagPanel.classList.toggle('open');
    toggleDiagBtn.classList.toggle('audit-active', open);
});

profilesToggle.addEventListener('click', () => {
    const open = profilesPanel.classList.toggle('open');
    profilesArrow.textContent = open ? '▲' : '▼';
});

metaToggle.addEventListener('click', () => {
    const open = metaPanel.classList.toggle('open');
    metaArrow.textContent = open ? '▲' : '▼';
});

manualToggle.addEventListener('click', () => {
    const open = manualControls.classList.toggle('open');
    toggleArrow.textContent = open ? '▲' : '▼';
});

function getTargetDimensions(origW, origH, mode) {
    const isLandscape = origW > origH;
    const ratio = origW / origH;

    if (mode === 'auto') {
        if (isLandscape) {
            return ratio > 1.55
                ? { w: 3840, h: 2160, label: '16:9 4K', cropNative: true }
                : { w: 4000, h: 3000, label: '4:3 12MP', cropNative: true };
        } else {
            return ratio < 0.66
                ? { w: 2160, h: 3840, label: '9:16 4K', cropNative: true }
                : { w: 3000, h: 4000, label: '3:4 12MP', cropNative: true };
        }
    }

    if (mode === 'ratio916') {
        return isLandscape
            ? { w: 3840, h: 2160, label: '16:9 4K', cropNative: true }
            : { w: 2160, h: 3840, label: '9:16 4K', cropNative: true };
    }

    if (mode === 'ratio34') {
        return isLandscape
            ? { w: 4000, h: 3000, label: '4:3 12MP', cropNative: true }
            : { w: 3000, h: 4000, label: '3:4 12MP', cropNative: true };
    }

    return { w: origW, h: origH, label: '1:1 Orig', cropNative: false };
}

async function handleFiles(files) {
    dropZone.style.display = 'none';
    projectQuickBar.style.display = 'none';
    workspace.style.display = 'none';
    processingOverlay.style.display = 'block';
    processingTitle.textContent = files.length > 1
        ? `Procesando lote de ${files.length} archivos en Web Worker...`
        : 'Decodificando y procesando máscaras en Web Worker...';

    setNowDateTimeInput();
    const baseDate = getSelectedDateObject();
    batchItems = [];
    sessionHistory = [];

    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        try {
            const auditRes = await S26Engine.auditOriginalFile(file);
            const decoded = await S26Engine.decodeImageOrRawFile(file);
            if (decoded.rawMeta) {
                auditRes.findings.unshift(`✓ ${decoded.rawMeta}`);
            }

            const img = await new Promise(res => {
                const im = new Image();
                im.onload = () => res(im);
                im.src = decoded.dataUrl;
            });

            batchItems.push({
                file,
                img,
                dataUrl: decoded.dataUrl,
                auditLogs: auditRes.findings,
                originalBuffer: decoded.isRaw ? null : auditRes.originalBuffer,
                outputBlob: null,
                fileName: formatSamsungFileName(baseDate, i, 'jpg'),
                sensorSeed: Math.floor(Math.random() * 100000) + 1337
            });
        } catch (err) {
            alert(err.message || `Error al abrir ${file.name}`);
        }
    }

    if (!batchItems.length) {
        processingOverlay.style.display = 'none';
        dropZone.style.display = 'block';
        projectQuickBar.style.display = 'flex';
        return;
    }

    activeIndex = 0;
    renderBatchStrip();
    await selectBatchItem(0);

    processingOverlay.style.display = 'none';
    workspace.style.display = 'block';
    updateCompareSlider(50);
}

function renderBatchStrip() {
    if (batchItems.length <= 1) {
        batchBar.style.display = 'none';
        downloadZipBtn.style.display = 'none';
        return;
    }
    batchBar.style.display = 'block';
    downloadZipBtn.style.display = 'flex';
    batchCountLabel.textContent = `Lote activo: ${batchItems.length} fotos`;
    zipBtnText.textContent = `Descargar Todo el Lote en ZIP (${batchItems.length} fotos)`;

    batchThumbs.innerHTML = '';
    batchItems.forEach((item, idx) => {
        const thumb = document.createElement('img');
        thumb.src = item.dataUrl;
        thumb.className = 'batch-thumb' + (idx === activeIndex ? ' active' : '');
        thumb.addEventListener('click', () => selectBatchItem(idx));
        batchThumbs.appendChild(thumb);
    });
}

applyBatchAllBtn.addEventListener('click', async () => {
    if (batchItems.length <= 1) return;
    const origLabel = applyBatchAllBtn.textContent;
    applyBatchAllBtn.disabled = true;

    for (let i = 0; i < batchItems.length; i++) {
        applyBatchAllBtn.textContent = `Aplicando ${i + 1}/${batchItems.length}...`;
        await processSingleItem(batchItems[i], i === activeIndex, false);
    }

    applyBatchAllBtn.textContent = '✓ Lote Sincronizado';
    setTimeout(() => {
        applyBatchAllBtn.textContent = origLabel;
        applyBatchAllBtn.disabled = false;
    }, 1500);
});

async function selectBatchItem(index) {
    activeIndex = index;
    const item = batchItems[index];
    if (!item) return;

    document.querySelectorAll('.batch-thumb').forEach((el, i) => {
        el.classList.toggle('active', i === index);
    });

    beforeImg.src = item.dataUrl;
    origResTag.textContent = `${item.img.width}×${item.img.height}`;
    auditBeforeList.innerHTML = item.auditLogs.map(line => `<li>${line}</li>`).join('');

    await processSingleItem(item, true, true);
}

function analyzeSceneOpticsAndLight(img) {
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 64;
    const sCtx = sampleCanvas.getContext('2d');
    sCtx.drawImage(img, 0, 0, 64, 64);
    const d = sCtx.getImageData(0, 0, 64, 64).data;
    let sumLum = 0, sumR = 0, sumB = 0;
    const pixels = 64 * 64;
    for (let i = 0; i < d.length; i += 4) {
        sumR += d[i];
        sumB += d[i + 2];
        sumLum += (d[i] * 0.299 + d[i+1] * 0.587 + d[i+2] * 0.114);
    }
    const avgLum = (sumLum / pixels) / 255;
    const warmthDiff = (sumR / pixels - sumB / pixels) / 255;

    let autoTemp = 0;
    if (warmthDiff < -0.02) autoTemp = 2;
    else if (warmthDiff > 0.14) autoTemp = -2;

    if (avgLum > 0.62) {
        return { iso: 50, shutterDenom: 1000, dof: 12, temp: autoTemp, skin: 20, grain: 8, sharp: 8, hdr: 0, sceneLabel: 'Día / Alta Luz' };
    } else if (avgLum > 0.35) {
        return { iso: 160, shutterDenom: 100, dof: 16, temp: autoTemp, skin: 24, grain: 10, sharp: 7, hdr: 0, sceneLabel: 'Interior / Espejo' };
    } else {
        return { iso: 500, shutterDenom: 40, dof: 20, temp: autoTemp, skin: 28, grain: 14, sharp: 6, hdr: 2, sceneLabel: 'Baja Luz f/1.7' };
    }
}

async function processSingleItem(item, updateUI = true, recordHistory = true) {
    const tStart = performance.now();
    const img = item.img;
    const { w, h, label: resLabel, cropNative } = getTargetDimensions(img.width, img.height, currentResolution);
    canvas.width = w;
    canvas.height = h;

    const lensCfg = S26Engine.lenses[currentLensKey];
    let autoSceneName = 'Manual';

    if (S26Engine.presets[currentPresetKey]?.isAuto) {
        const autoCfg = analyzeSceneOpticsAndLight(img);
        currentExifParams = { iso: autoCfg.iso, shutterDenom: autoCfg.shutterDenom };
        dofSlider.value = autoCfg.dof;
        tempSlider.value = autoCfg.temp;
        skinSlider.value = autoCfg.skin;
        grainSlider.value = autoCfg.grain;
        sharpSlider.value = autoCfg.sharp;
        hdrSlider.value = autoCfg.hdr;
        autoSceneName = autoCfg.sceneLabel;
        updateLabels();
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (cropNative) {
        S26Engine.drawSourceCover(ctx, img, img.width, img.height, w, h, 0.05, 1.002);
    } else {
        ctx.drawImage(img, 0, 0, w, h);
    }

    const seed = (item.sensorSeed || 1731) | 0;
    const { imageData, diagnostics } = await S26Engine.processPixelsAsync(
        ctx,
        w,
        h,
        {
            dofFalloff: parseInt(dofSlider.value, 10) / 100,
            tempShift: parseInt(tempSlider.value, 10),
            sharp: parseInt(sharpSlider.value, 10) / 100,
            grain: parseInt(grainSlider.value, 10),
            hdrAmount: parseInt(hdrSlider.value, 10) / 100,
            poreStrength: parseInt(skinSlider.value, 10) / 100,
            aberration: lensCfg.aberration,
            vignetteStrength: lensCfg.vignette,
            staticSeed: seed,
            temporalSeed: seed
        },
        pct => {
            if (workerProgressText) {
                workerProgressText.textContent = `Procesando bloques en Web Worker: ${pct}%`;
            }
        }
    );

    const elapsedMs = Math.round(performance.now() - tStart);

    if (updateUI) {
        drawHistogram(imageData);
        diagLumVal.textContent = `${diagnostics.avgLumPct}%`;
        diagHiVal.textContent = `${diagnostics.highlightClipPct}%`;
        diagShadVal.textContent = `${diagnostics.shadowClipPct}%`;
        diagNoiseVal.textContent = `${diagnostics.noiseIndex}`;
        workerRenderTimeTag.textContent = `Worker: ${elapsedMs} ms`;
    }

    return new Promise(resolve => {
        canvas.toBlob(async function (rawBlob) {
            const rawBuffer = await rawBlob.arrayBuffer();
            const thumbData = await S26Engine.createExifThumbnailBytes(canvas);
            const captureDate = new Date(getSelectedDateObject().getTime() + activeIndex * 2000);
            item.fileName = formatSamsungFileName(getSelectedDateObject(), activeIndex, 'jpg');

            const policy = exifPolicySelect.value;
            const activeGps = getActiveGpsConfig();
            let finalExifBuffer;

            if (policy === 'transparent') {
                finalExifBuffer = S26Engine.injectTransparentExif(
                    rawBuffer,
                    item.originalBuffer,
                    currentLensKey,
                    autoSceneName
                );
            } else {
                finalExifBuffer = S26Engine.injectSamsungS26UltraExif(
                    rawBuffer,
                    w,
                    h,
                    currentExifParams.iso,
                    currentExifParams.shutterDenom,
                    captureDate,
                    thumbData,
                    currentLensKey,
                    activeGps
                );
            }

            const finalBlob = new Blob([finalExifBuffer], { type: 'image/jpeg' });
            item.outputBlob = finalBlob;

            if (updateUI) {
                if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
                currentPreviewUrl = URL.createObjectURL(finalBlob);
                afterImg.src = currentPreviewUrl;

                const t = parseInt(tempSlider.value, 10);
                const tempStr = (t > 0 ? `+${t}` : t) + 'K';

                fileMetaInfo.textContent = item.fileName;
                exifModeBadge.textContent = policy === 'transparent' ? 'EXIF Transparente' : 'samsung SM-S948B';
                exifLensTag.textContent = lensCfg.label;
                hudLensSpec.textContent = lensCfg.label;
                exifIsoTag.textContent = `ISO ${currentExifParams.iso}`;
                exifShutterTag.textContent = `1/${currentExifParams.shutterDenom}s`;
                exifResTag.textContent = `${w}×${h}`;
                exifAwbTag.textContent = `AWB ${tempStr}`;

                afterBadge.textContent = `PROVISUAL 2.2 · ${resLabel.toUpperCase()}`;
                downloadBtnText.textContent = `Descargar Foto (${resLabel})`;

                if (currentResolution === 'auto') {
                    autoResTag.textContent = resLabel;
                    resDecisionHint.textContent = `Nativo: ${resLabel} (${w}×${h})`;
                } else {
                    autoResTag.textContent = '9:16 / 3:4';
                    resDecisionHint.textContent = `Seleccionado: ${w}×${h}`;
                }

                opticsDecisionHint.textContent = `Poros piel ${skinSlider.value}% · ISP ${sharpSlider.value}% · ${elapsedMs}ms`;

                if (policy === 'transparent') {
                    auditAfterList.innerHTML = `
                        <li>✓ Política: Transparente y Verificable</li>
                        <li>✓ Metadatos originales preservados</li>
                        <li>✓ Etiqueta XMP: Perfil Simulado (${lensCfg.label})</li>
                        <li>✓ Máscara selectiva piel/cabello aplicada</li>
                        <li>✓ Salida: ${w}×${h} (${resLabel})</li>
                    `;
                } else {
                    const gpsAuditLine = activeGps
                        ? `<li>✓ GPS EXIF: ${activeGps.lat.toFixed(4)}, ${activeGps.lon.toFixed(4)} (${activeGps.alt}m)</li>`
                        : `<li>✓ GPS EXIF: Omitido (Privado)</li>`;
                    auditAfterList.innerHTML = `
                        <li>✓ EXIF JEITA: samsung SM-S948B</li>
                        <li>✓ MakerNote Samsung (0x927C)</li>
                        ${gpsAuditLine}
                        <li>✓ Perfil Color: ICC sRGB (APP2)</li>
                        <li>✓ IFD1 Thumb (${thumbData.w}×${thumbData.h})</li>
                        <li>✓ Salida: ${w}×${h} (${resLabel})</li>
                    `;
                }

                if (recordHistory) {
                    pushHistoryState(`${lensCfg.label.split(' ')[0]} · Piel ${skinSlider.value}%`);
                }
            }

            resolve(finalBlob);
        }, 'image/jpeg', 0.93);
    });
}

lensBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        currentLensKey = btn.dataset.lens;
        lensBtns.forEach(b => b.classList.toggle('active', b.dataset.lens === currentLensKey));
        scheduleProcess(true);
    });
});

resBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        const mode = btn.dataset.res;
        if (mode === currentResolution) return;
        currentResolution = mode;
        resBtns.forEach(b => b.classList.toggle('active', b.dataset.res === mode));
        scheduleProcess(true);
    });
});

function applyPreset(name) {
    const cfg = S26Engine.presets[name];
    if (!cfg) return;
    currentPresetKey = name;
    dofSlider.value = cfg.dof;
    tempSlider.value = cfg.temp;
    skinSlider.value = cfg.skin;
    grainSlider.value = cfg.grain;
    sharpSlider.value = cfg.sharp;
    hdrSlider.value = cfg.hdr;
    currentExifParams = { iso: cfg.iso, shutterDenom: cfg.shutterDenom };

    presetBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.preset === name));
    updateLabels();
    scheduleProcess(true);
}

presetBtns.forEach(btn => btn.addEventListener('click', () => applyPreset(btn.dataset.preset)));

function updateLabels() {
    dofVal.textContent = dofSlider.value + '%';
    const t = parseInt(tempSlider.value, 10);
    tempVal.textContent = (t > 0 ? `+${t}` : t) + ' K';
    skinVal.textContent = skinSlider.value + '%';
    grainVal.textContent = grainSlider.value;
    sharpVal.textContent = sharpSlider.value + '%';
    hdrVal.textContent = hdrSlider.value + '%';
}

function scheduleProcess(keepPreset = false) {
    updateLabels();
    if (!keepPreset) {
        currentPresetKey = 'custom';
        presetBtns.forEach(btn => btn.classList.remove('active'));
    }
    clearTimeout(renderTimeout);
    renderTimeout = setTimeout(() => {
        if (batchItems[activeIndex]) {
            processSingleItem(batchItems[activeIndex], true, true);
        }
    }, 90);
}

[dofSlider, tempSlider, skinSlider, grainSlider, sharpSlider, hdrSlider].forEach(sl => {
    sl.addEventListener('input', () => scheduleProcess(false));
});

exifPolicySelect.addEventListener('change', () => scheduleProcess(true));

gpsPresetSelect.addEventListener('change', () => {
    customGpsBox.style.display = gpsPresetSelect.value === 'custom' ? 'block' : 'none';
    scheduleProcess(true);
});

[exifDateTimeInput, customLatInput, customLonInput, customAltInput].forEach(inp => {
    inp.addEventListener('change', () => scheduleProcess(true));
});

zoomModeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        currentZoomMode = btn.dataset.zmode;
        zoomModeBtns.forEach(b => b.classList.toggle('active', b.dataset.zmode === currentZoomMode));
        compareWrapper.classList.remove('zoom-100', 'zoom-250');
        if (currentZoomMode === '100') compareWrapper.classList.add('zoom-100');
        if (currentZoomMode === '250') compareWrapper.classList.add('zoom-250');
    });
});

['mousedown', 'touchstart'].forEach(evt => {
    holdOrigBtn.addEventListener(evt, e => {
        e.preventDefault();
        holdOrigBtn.classList.add('active');
        updateCompareSlider(100);
    }, { passive: false });
});
['mouseup', 'mouseleave', 'touchend'].forEach(evt => {
    holdOrigBtn.addEventListener(evt, () => {
        holdOrigBtn.classList.remove('active');
        updateCompareSlider(50);
    });
});

let isDraggingCompare = false;
function updateCompareSlider(percent) {
    const clamped = Math.max(0, Math.min(100, percent));
    beforeOverlay.style.clipPath = `inset(0 ${100 - clamped}% 0 0)`;
    sliderLine.style.left = `${clamped}%`;
}
function handleCompareMove(clientX, clientY) {
    const rect = compareWrapper.getBoundingClientRect();
    const px = ((clientX - rect.left) / rect.width) * 100;
    const py = ((clientY - rect.top) / rect.height) * 100;
    if (currentZoomMode !== 'fit') {
        compareWrapper.style.setProperty('--zx', `${Math.max(0, Math.min(100, px))}%`);
        compareWrapper.style.setProperty('--zy', `${Math.max(0, Math.min(100, py))}%`);
    } else {
        updateCompareSlider(px);
    }
}

compareWrapper.addEventListener('mousedown', e => { isDraggingCompare = true; handleCompareMove(e.clientX, e.clientY); });
window.addEventListener('mousemove', e => { if (isDraggingCompare || currentZoomMode !== 'fit') handleCompareMove(e.clientX, e.clientY); });
window.addEventListener('mouseup', () => { isDraggingCompare = false; });
compareWrapper.addEventListener('touchstart', e => { isDraggingCompare = true; handleCompareMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
window.addEventListener('touchmove', e => { if (isDraggingCompare) handleCompareMove(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
window.addEventListener('touchend', () => { isDraggingCompare = false; });

downloadBtn.addEventListener('click', function () {
    const item = batchItems[activeIndex];
    if (!item || !item.outputBlob) return;
    const url = URL.createObjectURL(item.outputBlob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = item.fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 100);
});

copyClipBtn.addEventListener('click', async function () {
    try {
        const pngBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        const old = copyClipText.textContent;
        copyClipText.textContent = '✓ Copiada';
        setTimeout(() => { copyClipText.textContent = old; }, 1600);
    } catch (err) {
        copyClipText.textContent = 'No soportado';
        setTimeout(() => { copyClipText.textContent = 'Copiar Imagen'; }, 1600);
    }
});

downloadZipBtn.addEventListener('click', async function () {
    if (batchItems.length <= 1) return;
    const originalText = zipBtnText.textContent;
    zipBtnText.textContent = 'Procesando Lote en Worker...';
    downloadZipBtn.disabled = true;

    const zipEntries = [];
    for (let i = 0; i < batchItems.length; i++) {
        activeIndex = i;
        const blob = await processSingleItem(batchItems[i], i === batchItems.length - 1, false);
        const buf = await blob.arrayBuffer();
        zipEntries.push({ name: batchItems[i].fileName, buffer: buf });
    }

    const zipBlob = S26Engine.createZipBlob(zipEntries);
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = url;
    a.download = `ProVisual_Lote_${batchItems.length}_Fotos.zip`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 150);

    zipBtnText.textContent = originalText;
    downloadZipBtn.disabled = false;
});

shareBtn.addEventListener('click', async function () {
    const item = batchItems[activeIndex];
    if (!item || !item.outputBlob) return;
    const file = new File([item.outputBlob], item.fileName, { type: 'image/jpeg' });
    try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: item.fileName });
        } else {
            downloadBtn.click();
        }
    } catch (err) {
        if (err.name !== 'AbortError') console.error(err);
    }
});

/* =========================================================================
   LÓGICA APARTADO 3: ESTUDIO DE VIDEO UHD 4K (CLIPS < 3M · 38 MBPS + WAKE LOCK)
   ========================================================================= */
const videoDropZone = document.getElementById('videoDropZone');
const videoInput = document.getElementById('videoInput');
const videoWorkspace = document.getElementById('videoWorkspace');
const sourceVideoEl = document.getElementById('sourceVideoEl');
const videoPreviewCanvas = document.getElementById('videoPreviewCanvas');
const vpCtx = videoPreviewCanvas.getContext('2d', { alpha: false });

const videoFileNameTag = document.getElementById('videoFileNameTag');
const videoCodecChip = document.getElementById('videoCodecChip');
const videoResChip = document.getElementById('videoResChip');
const videoDurChip = document.getElementById('videoDurChip');
const videoFpsChip = document.getElementById('videoFpsChip');
const changeVideoBtn = document.getElementById('changeVideoBtn');
const videoPlayPauseBtn = document.getElementById('videoPlayPauseBtn');
const videoCompareOrigBtn = document.getElementById('videoCompareOrigBtn');
const videoTimeLabel = document.getElementById('videoTimeLabel');
const videoPreviewBadge = document.getElementById('videoPreviewBadge');

const videoResBtns = document.querySelectorAll('.video-res-btn');
const videoBpsBtns = document.querySelectorAll('.video-bps-btn');
const videoOrigResTag = document.getElementById('videoOrigResTag');
const videoResHint = document.getElementById('videoResHint');
const videoBitrateHint = document.getElementById('videoBitrateHint');

const videoManualToggle = document.getElementById('videoManualToggle');
const videoManualPanel = document.getElementById('videoManualPanel');
const videoToggleArrow = document.getElementById('videoToggleArrow');

const vSkinSlider = document.getElementById('vSkinSlider');
const vGrainSlider = document.getElementById('vGrainSlider');
const vTempSlider = document.getElementById('vTempSlider');
const vSharpSlider = document.getElementById('vSharpSlider');
const vHdrSlider = document.getElementById('vHdrSlider');
const vDofSlider = document.getElementById('vDofSlider');
const vOisCheck = document.getElementById('vOisCheck');

const vSkinVal = document.getElementById('vSkinVal');
const vGrainVal = document.getElementById('vGrainVal');
const vTempVal = document.getElementById('vTempVal');
const vSharpVal = document.getElementById('vSharpVal');
const vHdrVal = document.getElementById('vHdrVal');
const vDofVal = document.getElementById('vDofVal');

const videoProgressWrap = document.getElementById('videoProgressWrap');
const videoProgressLabel = document.getElementById('videoProgressLabel');
const videoProgressPct = document.getElementById('videoProgressPct');
const videoProgressFill = document.getElementById('videoProgressFill');

const renderVideoBtn = document.getElementById('renderVideoBtn');
const renderVideoBtnText = document.getElementById('renderVideoBtnText');
const shareVideoBtn = document.getElementById('shareVideoBtn');

const TARGET_VIDEO_FPS = 60;

let currentVideoUrl = null;
let currentVideoResMode = 'uhd916';
let currentVideoBitrate = 38_000_000;
let isVideoPeekingOrig = false;
let isRenderingVideo = false;
let lastRenderedVideoBlob = null;
let lastRenderedVideoName = '';
let previewAnimId = null;
let wakeLockSentinel = null;

let sharedAudioCtx = null;
let sharedSourceNode = null;

async function requestScreenWakeLock() {
    try {
        if ('wakeLock' in navigator && !wakeLockSentinel) {
            wakeLockSentinel = await navigator.wakeLock.request('screen');
        }
    } catch (_) {}
}

async function releaseScreenWakeLock() {
    try {
        if (wakeLockSentinel) {
            await wakeLockSentinel.release();
            wakeLockSentinel = null;
        }
    } catch (_) {}
}

videoManualToggle.addEventListener('click', () => {
    const open = videoManualPanel.classList.toggle('open');
    videoToggleArrow.textContent = open ? '▲' : '▼';
});

['dragenter', 'dragover'].forEach(evt => {
    videoDropZone.addEventListener(evt, e => { e.preventDefault(); videoDropZone.classList.add('dragover'); });
});
['dragleave', 'drop'].forEach(evt => {
    videoDropZone.addEventListener(evt, e => { e.preventDefault(); videoDropZone.classList.remove('dragover'); });
});

videoDropZone.addEventListener('drop', e => {
    const file = Array.from(e.dataTransfer.files).find(f => f.type.startsWith('video/'));
    if (file) loadVideoFile(file);
});

videoInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (file) loadVideoFile(file);
});

changeVideoBtn.addEventListener('click', () => {
    if (!isRenderingVideo) videoInput.click();
});

function getVideoTargetDimensions(vw, vh, mode) {
    if (mode === 'uhd916') return { w: 2160, h: 3840, label: '9:16 4K UHD' };
    if (mode === 'uhd169') return { w: 3840, h: 2160, label: '16:9 4K UHD' };
    if (mode === 'fhd916') return { w: 1080, h: 1920, label: '9:16 FHD' };

    return {
        w: Math.max(2, Math.round(vw / 2) * 2),
        h: Math.max(2, Math.round(vh / 2) * 2),
        label: 'Original Sin Recorte'
    };
}

function updateVideoStatusBadges() {
    const mbps = (currentVideoBitrate / 1_000_000).toFixed(1);
    const w = videoPreviewCanvas.width;
    const h = videoPreviewCanvas.height;
    const dur = sourceVideoEl.duration || 0;
    const estMB = dur > 0 ? ` · ~${Math.round((currentVideoBitrate / 8 / 1024 / 1024) * dur)} MB` : '';

    videoResChip.textContent = `${w}×${h}`;
    videoFpsChip.textContent = `${TARGET_VIDEO_FPS} FPS · ${mbps} Mbps`;
    videoResHint.textContent = `Salida real ${w}×${h} @ ${mbps} Mbps${estMB}`;
    videoBitrateHint.textContent = `${mbps} Mbps Reales${estMB}`;
    videoPreviewBadge.textContent = `${w >= 2160 ? 'UHD 4K' : 'FHD'} · ${mbps} MBPS REAL`;
    renderVideoBtnText.textContent = `Exportar Video (${w}×${h} · ${mbps} Mbps${estMB})`;
}

function formatTimeSec(sec) {
    if (!isFinite(sec)) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getBestSupportedVideoFormat() {
    const candidates = [
        { mime: 'video/mp4;codecs=avc1.640033,mp4a.40.2', ext: 'mp4', label: 'MP4 H.264 High' },
        { mime: 'video/mp4;codecs=avc1.4D402A,mp4a.40.2', ext: 'mp4', label: 'MP4 H.264 Main' },
        { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4', label: 'MP4 H.264' },
        { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
        { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM VP9' },
        { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM VP8' },
        { mime: 'video/webm', ext: 'webm', label: 'WebM' }
    ];
    for (const c of candidates) {
        if (window.MediaRecorder && MediaRecorder.isTypeSupported(c.mime)) {
            return c;
        }
    }
    return { mime: '', ext: 'webm', label: 'Default' };
}

function loadVideoFile(file) {
    if (currentVideoUrl) URL.revokeObjectURL(currentVideoUrl);
    currentVideoUrl = URL.createObjectURL(file);
    lastRenderedVideoBlob = null;
    shareVideoBtn.style.display = 'none';

    sourceVideoEl.removeAttribute('muted');
    sourceVideoEl.muted = false;
    sourceVideoEl.volume = 1.0;
    sourceVideoEl.src = currentVideoUrl;

    sourceVideoEl.onloadedmetadata = () => {
        const vw = sourceVideoEl.videoWidth || 1080;
        const vh = sourceVideoEl.videoHeight || 1920;
        const rawDur = sourceVideoEl.duration || 1;
        videoOrigResTag.textContent = `${vw}×${vh}`;

        currentVideoResMode = vw > vh ? 'uhd169' : 'uhd916';
        videoResBtns.forEach(b => b.classList.toggle('active', b.dataset.vres === currentVideoResMode));

        const target = getVideoTargetDimensions(vw, vh, currentVideoResMode);
        videoPreviewCanvas.width = target.w;
        videoPreviewCanvas.height = target.h;
        videoDurChip.textContent = `${rawDur.toFixed(1)}s`;
        videoTimeLabel.textContent = `00:00 / ${formatTimeSec(rawDur)}`;

        const fmt = getBestSupportedVideoFormat();
        videoCodecChip.textContent = fmt.label;
        lastRenderedVideoName = formatSamsungFileName(getSelectedDateObject(), 0, fmt.ext);
        videoFileNameTag.textContent = lastRenderedVideoName;

        updateVideoStatusBadges();
        videoDropZone.style.display = 'none';
        videoWorkspace.style.display = 'block';

        sourceVideoEl.currentTime = Math.min(0.1, rawDur * 0.05);
    };

    sourceVideoEl.onseeked = () => {
        if (!isRenderingVideo && sourceVideoEl.paused) {
            renderCleanQualityFrame(vpCtx, videoPreviewCanvas.width, videoPreviewCanvas.height, false);
        }
    };
}

function renderCleanQualityFrame(ctxTarget, w, h, isExporting) {
    const vw = sourceVideoEl.videoWidth;
    const vh = sourceVideoEl.videoHeight;
    if (!vw || !vh) return;

    ctxTarget.save();
    ctxTarget.imageSmoothingEnabled = true;
    ctxTarget.imageSmoothingQuality = 'high';

    if (!isVideoPeekingOrig || isExporting) {
        const hdrVal = parseInt(vHdrSlider.value, 10);
        const sharpVal = parseInt(vSharpSlider.value, 10);
        const tempVal = parseInt(vTempSlider.value, 10);
        const skinVal = parseInt(vSkinSlider.value, 10);
        const oisActive = vOisCheck && vOisCheck.checked;

        const contrastPct = 101 + Math.round(hdrVal * 0.26 + sharpVal * 0.18);
        const saturatePct = 101 + Math.round(hdrVal * 0.20 + skinVal * 0.08);
        const brightnessPct = 100 + Math.round(hdrVal * 0.08);
        const sepiaPct = tempVal > 0 ? Math.min(10, Math.round(tempVal * 0.4)) : 0;
        const hueDeg = tempVal < 0 ? Math.max(-8, Math.round(tempVal * 0.35)) : 0;

        ctxTarget.filter = `contrast(${contrastPct}%) saturate(${saturatePct}%) brightness(${brightnessPct}%) sepia(${sepiaPct}%) hue-rotate(${hueDeg}deg)`;
        S26Engine.drawSourceCover(
            ctxTarget,
            sourceVideoEl,
            vw,
            vh,
            w,
            h,
            oisActive ? 0.03 : 0,
            oisActive ? 1.003 : 1.0
        );
    } else {
        ctxTarget.filter = 'none';
        S26Engine.drawSourceCover(ctxTarget, sourceVideoEl, vw, vh, w, h, 0, 1);
    }

    ctxTarget.filter = 'none';
    ctxTarget.restore();
}

function startPreviewLoop() {
    cancelAnimationFrame(previewAnimId);
    function step() {
        if (!sourceVideoEl.paused && !sourceVideoEl.ended && !isRenderingVideo) {
            renderCleanQualityFrame(vpCtx, videoPreviewCanvas.width, videoPreviewCanvas.height, false);
            videoTimeLabel.textContent = `${formatTimeSec(sourceVideoEl.currentTime)} / ${formatTimeSec(sourceVideoEl.duration)}`;
            previewAnimId = requestAnimationFrame(step);
        } else if (sourceVideoEl.ended && !isRenderingVideo) {
            videoPlayPauseBtn.textContent = '▶ Reproducir Vista Previa';
        }
    }
    previewAnimId = requestAnimationFrame(step);
}

videoPlayPauseBtn.addEventListener('click', async () => {
    if (isRenderingVideo) return;
    if (sourceVideoEl.paused) {
        sourceVideoEl.loop = false;
        sourceVideoEl.removeAttribute('muted');
        sourceVideoEl.muted = false;
        sourceVideoEl.volume = 1.0;
        if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
            await sharedAudioCtx.resume().catch(() => {});
        }
        await sourceVideoEl.play();
        videoPlayPauseBtn.textContent = '⏸ Pausar Vista Previa';
        startPreviewLoop();
    } else {
        sourceVideoEl.pause();
        videoPlayPauseBtn.textContent = '▶ Reproducir Vista Previa';
    }
});

['mousedown', 'touchstart'].forEach(evt => {
    videoCompareOrigBtn.addEventListener(evt, e => {
        e.preventDefault();
        isVideoPeekingOrig = true;
        videoCompareOrigBtn.classList.add('active');
        videoPreviewBadge.textContent = 'ORIGINAL SIN CORREGIR';
        if (sourceVideoEl.paused) {
            renderCleanQualityFrame(vpCtx, videoPreviewCanvas.width, videoPreviewCanvas.height, false);
        }
    }, { passive: false });
});

['mouseup', 'mouseleave', 'touchend'].forEach(evt => {
    videoCompareOrigBtn.addEventListener(evt, () => {
        isVideoPeekingOrig = false;
        videoCompareOrigBtn.classList.remove('active');
        updateVideoStatusBadges();
        if (sourceVideoEl.paused) {
            renderCleanQualityFrame(vpCtx, videoPreviewCanvas.width, videoPreviewCanvas.height, false);
        }
    });
});

videoResBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (isRenderingVideo) return;
        currentVideoResMode = btn.dataset.vres;
        videoResBtns.forEach(b => b.classList.toggle('active', b.dataset.vres === currentVideoResMode));
        const target = getVideoTargetDimensions(sourceVideoEl.videoWidth, sourceVideoEl.videoHeight, currentVideoResMode);
        videoPreviewCanvas.width = target.w;
        videoPreviewCanvas.height = target.h;
        updateVideoStatusBadges();
        if (sourceVideoEl.paused) {
            renderCleanQualityFrame(vpCtx, target.w, target.h, false);
        }
    });
});

videoBpsBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        if (isRenderingVideo) return;
        currentVideoBitrate = parseInt(btn.dataset.bps, 10);
        videoBpsBtns.forEach(b => b.classList.toggle('active', b.dataset.bps === btn.dataset.bps));
        updateVideoStatusBadges();
    });
});

function updateVideoLabels() {
    vSkinVal.textContent = vSkinSlider.value + '%';
    vGrainVal.textContent = vGrainSlider.value;
    const vt = parseInt(vTempSlider.value, 10);
    vTempVal.textContent = (vt > 0 ? `+${vt}` : vt) + ' K';
    vSharpVal.textContent = vSharpSlider.value + '%';
    vHdrVal.textContent = vHdrSlider.value + '%';
    vDofVal.textContent = vDofSlider.value + '%';
}

[vSkinSlider, vGrainSlider, vTempSlider, vSharpSlider, vHdrSlider, vDofSlider, vOisCheck].forEach(el => {
    el.addEventListener('input', () => {
        updateVideoLabels();
        if (sourceVideoEl.paused && !isRenderingVideo) {
            renderCleanQualityFrame(vpCtx, videoPreviewCanvas.width, videoPreviewCanvas.height, false);
        }
    });
});

renderVideoBtn.addEventListener('click', async () => {
    if (isRenderingVideo || !sourceVideoEl.src) return;
    isRenderingVideo = true;
    renderVideoBtn.disabled = true;
    await requestScreenWakeLock();

    const mbps = (currentVideoBitrate / 1_000_000).toFixed(1);
    renderVideoBtnText.textContent = `Exportando ${videoPreviewCanvas.width}×${videoPreviewCanvas.height} @ ${mbps} Mbps...`;
    videoProgressWrap.style.display = 'block';
    videoProgressFill.style.width = '0%';
    videoProgressPct.textContent = '0%';
    videoProgressLabel.textContent = `Renderizando (pantalla activa) · ${mbps} Mbps...`;

    sourceVideoEl.pause();
    sourceVideoEl.loop = false;
    sourceVideoEl.removeAttribute('muted');
    sourceVideoEl.muted = false;
    sourceVideoEl.volume = 1.0;
    videoPlayPauseBtn.textContent = '▶ Reproducir Vista Previa';

    const outW = videoPreviewCanvas.width;
    const outH = videoPreviewCanvas.height;
    const formatInfo = getBestSupportedVideoFormat();
    const fileName = formatSamsungFileName(new Date(), 0, formatInfo.ext);
    lastRenderedVideoName = fileName;
    videoFileNameTag.textContent = fileName;

    const exactDuration = Math.max(0.1, sourceVideoEl.duration || 1);

    let destNode = null;
    let gainNode = null;
    const audioTracks = [];

    try {
        if (!sharedAudioCtx) {
            sharedAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
            sharedSourceNode = sharedAudioCtx.createMediaElementSource(sourceVideoEl);
        }
        if (sharedAudioCtx.state === 'suspended') {
            await sharedAudioCtx.resume();
        }

        gainNode = sharedAudioCtx.createGain();
        gainNode.gain.value = 1.0;

        destNode = sharedAudioCtx.createMediaStreamDestination();
        sharedSourceNode.connect(gainNode);
        gainNode.connect(destNode);

        destNode.stream.getAudioTracks().forEach(track => audioTracks.push(track));
    } catch (_) {
        const rawStream = sourceVideoEl.captureStream
            ? sourceVideoEl.captureStream()
            : (sourceVideoEl.mozCaptureStream ? sourceVideoEl.mozCaptureStream() : null);
        if (rawStream) {
            rawStream.getAudioTracks().forEach(track => audioTracks.push(track));
        }
    }

    sourceVideoEl.currentTime = 0;
    await new Promise(res => {
        const done = () => {
            sourceVideoEl.removeEventListener('seeked', done);
            res();
        };
        sourceVideoEl.addEventListener('seeked', done);
    });

    renderCleanQualityFrame(vpCtx, outW, outH, true);
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));

    const canvasStream = videoPreviewCanvas.captureStream(TARGET_VIDEO_FPS);
    const combinedStream = new MediaStream();
    canvasStream.getVideoTracks().forEach(track => combinedStream.addTrack(track));
    audioTracks.forEach(track => combinedStream.addTrack(track));

    const recorderOptions = formatInfo.mime
        ? { mimeType: formatInfo.mime, videoBitsPerSecond: currentVideoBitrate, audioBitsPerSecond: 256_000 }
        : { videoBitsPerSecond: currentVideoBitrate, audioBitsPerSecond: 256_000 };

    const recorder = new MediaRecorder(combinedStream, recorderOptions);
    const chunks = [];
    recorder.ondataavailable = e => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    const recordingStopped = new Promise(resolve => {
        recorder.onstop = resolve;
    });

    recorder.start(250);
    await new Promise(r => setTimeout(r, 80));
    await sourceVideoEl.play();

    await new Promise(resolve => {
        let finished = false;
        const finishRender = () => {
            if (finished) return;
            finished = true;
            sourceVideoEl.removeEventListener('ended', finishRender);
            clearInterval(watchdog);
            resolve();
        };

        sourceVideoEl.addEventListener('ended', finishRender);

        const watchdog = setInterval(() => {
            if (sourceVideoEl.ended || sourceVideoEl.paused || sourceVideoEl.currentTime >= exactDuration - 0.04) {
                sourceVideoEl.pause();
                finishRender();
            }
        }, 60);

        function onFrameStep() {
            if (finished) return;
            if (sourceVideoEl.paused || sourceVideoEl.ended) {
                finishRender();
                return;
            }
            renderCleanQualityFrame(vpCtx, outW, outH, true);
            const pct = Math.min(99, Math.round((sourceVideoEl.currentTime / exactDuration) * 100));
            videoProgressFill.style.width = `${pct}%`;
            videoProgressPct.textContent = `${pct}%`;
            videoTimeLabel.textContent = `${formatTimeSec(sourceVideoEl.currentTime)} / ${formatTimeSec(exactDuration)}`;

            if (typeof sourceVideoEl.requestVideoFrameCallback === 'function') {
                sourceVideoEl.requestVideoFrameCallback(onFrameStep);
            } else {
                requestAnimationFrame(onFrameStep);
            }
        }

        if (typeof sourceVideoEl.requestVideoFrameCallback === 'function') {
            sourceVideoEl.requestVideoFrameCallback(onFrameStep);
        } else {
            requestAnimationFrame(onFrameStep);
        }
    });

    renderCleanQualityFrame(vpCtx, outW, outH, true);

    if (recorder.state !== 'inactive') {
        recorder.stop();
    }
    await recordingStopped;

    try {
        if (sharedSourceNode && gainNode) sharedSourceNode.disconnect(gainNode);
        if (gainNode) gainNode.disconnect();
    } catch (_) {}

    await releaseScreenWakeLock();

    videoProgressFill.style.width = '100%';
    videoProgressPct.textContent = '100%';
    videoProgressLabel.textContent = `✓ Exportado (${outW}×${outH} @ ${mbps} Mbps, con audio)`;

    const finalVideoBlob = new Blob(chunks, { type: formatInfo.mime || 'video/mp4' });
    lastRenderedVideoBlob = finalVideoBlob;

    const dlUrl = URL.createObjectURL(finalVideoBlob);
    const a = document.createElement('a');
    a.style.display = 'none';
    a.href = dlUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(dlUrl);
    }, 2000);

    shareVideoBtn.style.display = 'flex';
    isRenderingVideo = false;
    renderVideoBtn.disabled = false;
    updateVideoStatusBadges();
});

shareVideoBtn.addEventListener('click', async () => {
    if (!lastRenderedVideoBlob) return;
    const file = new File([lastRenderedVideoBlob], lastRenderedVideoName, { type: lastRenderedVideoBlob.type });
    try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: lastRenderedVideoName });
        } else {
            const url = URL.createObjectURL(lastRenderedVideoBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = lastRenderedVideoName;
            document.body.appendChild(a);
            a.click();
            setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 150);
        }
    } catch (err) {
        if (err.name !== 'AbortError') console.error(err);
    }
});