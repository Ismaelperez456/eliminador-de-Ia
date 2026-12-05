/* =========================================================================
   WEB WORKER: MOTOR ÓPTICO PROVISUAL 2.0 (PROCESAMIENTO POR BLOQUES + MÁSCARAS)
   ========================================================================= */

function hash2D(x, y, seed) {
    let h = Math.imul(x ^ seed, 374761393) + Math.imul(y ^ (seed >>> 3), 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x, y, seed) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const n00 = hash2D(xi, yi, seed);
    const n10 = hash2D(xi + 1, yi, seed);
    const n01 = hash2D(xi, yi + 1, seed);
    const n11 = hash2D(xi + 1, yi + 1, seed);
    const nx0 = n00 + u * (n10 - n00);
    const nx1 = n01 + u * (n11 - n01);
    return nx0 + v * (nx1 - nx0);
}

function clampByte(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : v);
}

self.onmessage = function (e) {
    const { jobId, buffer, width, height, opts } = e.data;
    const src = new Uint8ClampedArray(buffer);
    const out = new Uint8ClampedArray(src.length);
    out.set(src);

    const {
        dofFalloff,
        tempShift,
        sharp,
        grain,
        hdrAmount,
        poreStrength,
        aberration,
        vignetteStrength,
        staticSeed,
        temporalSeed
    } = opts;

    const w = width;
    const h = height;
    const halfW = w * 0.5;
    const halfH = h * 0.5;
    const maxDist = Math.hypot(halfW, halfH);

    // Precalcular luminancia para máscaras Sobel (bordes) y detección rápida
    const lumMap = new Float32Array(w * h);
    let lumSum = 0;
    let clippedHighlights = 0;
    let clippedShadows = 0;
    let noiseAcc = 0;
    let noiseSamples = 0;

    for (let i = 0, p = 0; i < src.length; i += 4, p++) {
        const l = (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
        lumMap[p] = l;
        lumSum += l;
        if (l > 0.96) clippedHighlights++;
        if (l < 0.03) clippedShadows++;
    }

    const blockRows = Math.max(32, Math.floor(h / 12));

    for (let y = 1; y < h - 1; y++) {
        if (y % blockRows === 0) {
            self.postMessage({
                type: 'progress',
                jobId,
                pct: Math.round((y / h) * 100)
            });
        }

        const yEven = (y & 1) === 0;
        const rowPrnu = (hash2D(0, y, staticSeed) - 0.5) * 0.42;
        const rowOffset = y * w;

        for (let x = 1; x < w - 1; x++) {
            const xEven = (x & 1) === 0;
            const pIdx = rowOffset + x;
            const idx = pIdx * 4;

            const dx = x - halfW;
            const dy = y - halfH;
            const radialFactor = Math.pow(Math.hypot(dx, dy) / maxDist, 2);

            // Aberración cromática lateral en bordes ópticos
            let rSampleX = x;
            let bSampleX = x;
            if (radialFactor > 0.14 && aberration > 0) {
                const shift = Math.round(aberration * radialFactor * (dx > 0 ? 1 : -1));
                rSampleX = Math.min(w - 2, Math.max(1, x + shift));
                bSampleX = Math.min(w - 2, Math.max(1, x - shift));
            }

            const rIdx = (rowOffset + rSampleX) * 4;
            const bIdx = (rowOffset + bSampleX) * 4;

            const rRaw = src[rIdx];
            const gRaw = src[idx + 1];
            const bRaw = src[bIdx + 2];
            const lum = lumMap[pIdx];

            // 1. MÁSCARA DE BORDES (Gradiente Sobel 3x3)
            const tl = lumMap[pIdx - w - 1];
            const tc = lumMap[pIdx - w];
            const tr = lumMap[pIdx - w + 1];
            const ml = lumMap[pIdx - 1];
            const mr = lumMap[pIdx + 1];
            const bl = lumMap[pIdx + w - 1];
            const bc = lumMap[pIdx + w];
            const br = lumMap[pIdx + w + 1];

            const gx = -tl - 2 * ml - bl + tr + 2 * mr + br;
            const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
            const edgeMag = Math.min(1, Math.hypot(gx, gy) * 1.8);

            // Estimación de ruido en zonas planas (para diagnóstico)
            if (edgeMag < 0.08 && (x & 3) === 0 && (y & 3) === 0) {
                noiseAcc += Math.abs(lum - (tc + bc + ml + mr) * 0.25);
                noiseSamples++;
            }

            // 2. MÁSCARA PROBABILÍSTICA DE PIEL (Espacio RGB + YCbCr)
            const cb = 128 - 0.168736 * rRaw - 0.331264 * gRaw + 0.5 * bRaw;
            const cr = 128 + 0.5 * rRaw - 0.418688 * gRaw - 0.081312 * bRaw;
            const rgbSkinCond = rRaw > 68 && gRaw > 34 && bRaw > 18 &&
                rRaw > gRaw && rRaw > bRaw && (rRaw - gRaw) > 8;
            const yccSkinCond = cr >= 133 && cr <= 176 && cb >= 77 && cb <= 127;

            let skinMask = 0;
            if (rgbSkinCond && yccSkinCond) {
                const crDist = 1 - Math.min(1, Math.abs(cr - 152) / 24);
                const cbDist = 1 - Math.min(1, Math.abs(cb - 104) / 24);
                skinMask = Math.max(0, Math.min(1, (crDist * 0.55 + cbDist * 0.45) * (1 - edgeMag * 0.85)));
            }

            // 3. DETECCIÓN DE HEBRAS / CABELLO FINO
            const gNeighborAvg = (
                src[idx - w * 4 + 1] +
                src[idx + w * 4 + 1] +
                src[idx - 4 + 1] +
                src[idx + 4 + 1]
            ) * 0.25;
            const isHairStrand = (gNeighborAvg - gRaw) > 5.0 && lum < 0.56;

            // 4. POROS ESTOCÁSTICOS SOLO DONDE HAY MÁSCARA DE PIEL
            let skinOrganicDelta = 0;
            if (poreStrength > 0 && skinMask > 0.08 && !isHairStrand) {
                const nFine = hash2D(x, y, staticSeed);
                const nCell = valueNoise2D(x * 0.44, y * 0.44, staticSeed + 97);
                const blueNoise = (nFine - nCell) * 2.05;
                const macroTone = (valueNoise2D(x * 0.058, y * 0.058, staticSeed + 503) - 0.5) * 6.5;
                const porePit = nFine < 0.21 ? -(0.21 - nFine) * 17.5 : (nFine - 0.5) * 2.4;

                skinOrganicDelta = (blueNoise * 2.7 + porePit + macroTone) * poreStrength * skinMask;
            }

            // 5. ACUTANCIA ISP Y CAÍDA DE ENFOQUE EN FONDO/BORDES
            const sharpMix = isHairStrand
                ? sharp * 0.14
                : sharp * (0.32 + edgeMag * 0.18) * (1 - skinMask * 0.35);

            // El desenfoque óptico actúa más en bordes radiales sin bordes fuertes ni piel
            const bgFactor = Math.max(0, radialFactor - 0.28) * (1 - edgeMag * 0.7) * (1 - skinMask * 0.8);
            const edgeBlurMix = isHairStrand ? 0 : dofFalloff * bgFactor * 0.32;

            const shadowLift = hdrAmount * 11 * Math.pow(1 - lum, 2.2);
            const highlightRoll = hdrAmount * 7 * Math.pow(lum, 2.5);
            const toneShift = shadowLift - highlightRoll;

            const shadowWeight = 1.2 - lum * 0.76;
            const vignette = 1 - radialFactor * vignetteStrength;

            const colPrnu = (hash2D(x, 0, staticSeed + 19) - 0.5) * 0.42;
            const prnuPixel = (rowPrnu + colPrnu) * (grain / 12);

            const bayerOffsets = [
                ((yEven && xEven) ? 0.30 : -0.13) + prnuPixel,
                ((yEven !== xEven) ? 0.18 : -0.10) + prnuPixel,
                ((!yEven && !xEven) ? 0.33 : -0.14) + prnuPixel
            ];

            const channels = [
                { srcIdx: rIdx, c: 0 },
                { srcIdx: idx,  c: 1 },
                { srcIdx: bIdx, c: 2 }
            ];

            const rgbOut = [0, 0, 0];

            for (let k = 0; k < 3; k++) {
                const { srcIdx, c } = channels[k];
                let val = src[srcIdx + c];

                const neighbors =
                    src[srcIdx - w * 4 + c] +
                    src[srcIdx + w * 4 + c] +
                    src[srcIdx - 4 + c] +
                    src[srcIdx + 4 + c];
                const avgN = neighbors * 0.25;

                if (sharpMix > 0) {
                    const detail = val - avgN;
                    const dampedDetail = Math.abs(detail) > 22 ? detail * 0.28 : detail;
                    val = val + dampedDetail * sharpMix * 1.6;
                }

                if (edgeBlurMix > 0) {
                    val = val * (1 - edgeBlurMix) + avgN * edgeBlurMix;
                }

                const kelvinBias = c === 0 ? tempShift * 0.65 : (c === 2 ? -tempShift * 0.65 : tempShift * 0.1);
                const channelNoiseBoost = c === 2 ? 1.16 : (c === 0 ? 1.03 : 0.85);
                const gRand = (
                    hash2D(x + k * 31, y + k * 17, temporalSeed + 701) +
                    hash2D(x - k * 13, y + k * 29, temporalSeed + 911) - 1.0
                );

                const noise = grain > 0
                    ? gRand * grain * 1.22 * shadowWeight * channelNoiseBoost + bayerOffsets[c]
                    : bayerOffsets[c];

                rgbOut[k] = (val + toneShift + skinOrganicDelta + kelvinBias) * vignette + noise;
            }

            const avg = (rgbOut[0] + rgbOut[1] + rgbOut[2]) / 3;
            const vibranceBoost = 1 + hdrAmount * 0.10;
            for (let k = 0; k < 3; k++) {
                const finalVal = avg + (rgbOut[k] - avg) * vibranceBoost;
                out[idx + k] = clampByte(finalVal);
            }
        }
    }

    const totalPixels = w * h;
    const diagnostics = {
        avgLumPct: Math.round((lumSum / totalPixels) * 100),
        highlightClipPct: +((clippedHighlights / totalPixels) * 100).toFixed(2),
        shadowClipPct: +((clippedShadows / totalPixels) * 100).toFixed(2),
        noiseIndex: noiseSamples > 0 ? +((noiseAcc / noiseSamples) * 100).toFixed(2) : 0
    };

    self.postMessage({
        type: 'done',
        jobId,
        buffer: out.buffer,
        diagnostics
    }, [out.buffer]);
};