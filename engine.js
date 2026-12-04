/* =========================================================================
   MOTOR ÓPTICO COMPARTIDO (FOTO Y VIDEO) + EXIF SM-S948B + EMPACADOR ZIP
   ========================================================================= */

const S26Engine = (() => {
    const lenses = {
        uw:    { label: '13mm · f/2.2',  focal35: 13,  focalRealNum: 220,  fNum: 22, modelName: 'Samsung S26 Ultra Rear Ultra Wide Camera 13mm f/2.2', aberration: 0.9, vignette: 0.024 },
        wide:  { label: '23mm · f/1.7',  focal35: 23,  focalRealNum: 630,  fNum: 17, modelName: 'Samsung S26 Ultra Rear Wide Camera 23mm f/1.7',       aberration: 0.5, vignette: 0.012 },
        tele3: { label: '70mm · f/2.4',  focal35: 70,  focalRealNum: 1860, fNum: 24, modelName: 'Samsung S26 Ultra Rear Telephoto Camera 70mm f/2.4',  aberration: 0.3, vignette: 0.008 },
        tele5: { label: '115mm · f/3.4', focal35: 115, focalRealNum: 3050, fNum: 34, modelName: 'Samsung S26 Ultra Rear Super Telephoto 115mm f/3.4',  aberration: 0.25, vignette: 0.010 }
    };

    const gpsLocations = {
        none:    null,
        tafi:    { name: 'Tafí Viejo', lat: -26.7325, lon: -65.2592, alt: 595 },
        smt:     { name: 'S.M. Tucumán', lat: -26.8241, lon: -65.2226, alt: 431 },
        bsas:    { name: 'Buenos Aires', lat: -34.6037, lon: -58.3816, alt: 25 },
        seattle: { name: 'Seattle', lat: 47.6062, lon: -122.3321, alt: 52 }
    };

    const presets = {
        direct:   { dof: 16, temp: 0, skin: 24, grain: 10, sharp: 7, hdr: 0, iso: 160, shutterDenom: 100,  isAuto: true  },
        dia:      { dof: 12, temp: 2, skin: 18, grain: 7,  sharp: 8, hdr: 2, iso: 50,  shutterDenom: 1000, isAuto: false },
        espejo:   { dof: 18, temp: 2, skin: 25, grain: 11, sharp: 6, hdr: 0, iso: 200, shutterDenom: 80,   isAuto: false },
        interior: { dof: 22, temp: 3, skin: 28, grain: 15, sharp: 6, hdr: 2, iso: 640, shutterDenom: 40,   isAuto: false }
    };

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

    function applyProVisualPixelPipeline(ctxTarget, w, h, opts) {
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

        const imageData = ctxTarget.getImageData(0, 0, w, h);
        const data = imageData.data;
        const copy = new Uint8ClampedArray(data);

        const halfW = w * 0.5;
        const halfH = h * 0.5;
        const maxDist = Math.hypot(halfW, halfH);

        for (let y = 1; y < h - 1; y++) {
            const yEven = (y & 1) === 0;
            const rowPrnu = (hash2D(0, y, staticSeed) - 0.5) * 0.45;
            for (let x = 1; x < w - 1; x++) {
                const xEven = (x & 1) === 0;
                const idx = (y * w + x) * 4;
                const dx = x - halfW;
                const dy = y - halfH;
                const radialFactor = Math.pow(Math.hypot(dx, dy) / maxDist, 2);

                let rSampleX = x;
                let bSampleX = x;
                if (radialFactor > 0.12 && aberration > 0) {
                    const shift = Math.round(aberration * radialFactor * (dx > 0 ? 1 : -1));
                    rSampleX = Math.min(w - 2, Math.max(1, x + shift));
                    bSampleX = Math.min(w - 2, Math.max(1, x - shift));
                }

                const rIdx = (y * w + rSampleX) * 4;
                const bIdx = (y * w + bSampleX) * 4;

                const rRaw = copy[rIdx];
                const gRaw = copy[idx + 1];
                const bRaw = copy[bIdx + 2];

                const lum = (rRaw * 0.299 + gRaw * 0.587 + bRaw * 0.114) / 255;

                const isSkinPixel = rRaw > 75 && gRaw > 35 && bRaw > 18 &&
                    rRaw > gRaw && rRaw > bRaw && (rRaw - gRaw) > 10;

                const gN = (
                    copy[idx - w * 4 + 1] +
                    copy[idx + w * 4 + 1] +
                    copy[idx - 4 + 1] +
                    copy[idx + 4 + 1]
                ) * 0.25;
                const isHairStrand = (gN - gRaw) > 5.5 && lum < 0.55;

                let skinOrganicDelta = 0;
                if (poreStrength > 0 && !isHairStrand) {
                    const nFine = hash2D(x, y, staticSeed);
                    const nCell = valueNoise2D(x * 0.42, y * 0.42, staticSeed + 97);
                    const blueNoise = (nFine - nCell) * 2.1;

                    if (isSkinPixel) {
                        const macroTone = (valueNoise2D(x * 0.062, y * 0.062, staticSeed + 503) - 0.5) * 7.2;
                        const porePit = nFine < 0.22 ? -(0.22 - nFine) * 18.5 : (nFine - 0.5) * 2.6;
                        skinOrganicDelta = (blueNoise * 2.8 + porePit + macroTone) * poreStrength;
                    } else {
                        skinOrganicDelta = blueNoise * 1.9 * poreStrength;
                    }
                }

                const mix = isHairStrand ? sharp * 0.12 : sharp * 0.34;
                const edgeBlurMix = isHairStrand ? 0 : dofFalloff * Math.max(0, radialFactor - 0.30) * 0.28;

                const channels = [
                    { srcIdx: rIdx, c: 0 },
                    { srcIdx: idx,  c: 1 },
                    { srcIdx: bIdx, c: 2 }
                ];

                const shadowLift = hdrAmount * 11 * Math.pow(1 - lum, 2.2);
                const highlightRoll = hdrAmount * 7 * Math.pow(lum, 2.5);
                const toneShift = shadowLift - highlightRoll;

                const shadowWeight = 1.22 - lum * 0.78;
                const vignette = 1 - radialFactor * vignetteStrength;
                const rgbOut = [0, 0, 0];

                const colPrnu = (hash2D(x, 0, staticSeed + 19) - 0.5) * 0.45;
                const prnuPixel = (rowPrnu + colPrnu) * (grain / 12);

                const bayerGainR = (yEven && xEven) ? 0.32 : -0.14;
                const bayerGainG = (yEven !== xEven) ? 0.20 : -0.11;
                const bayerGainB = (!yEven && !xEven) ? 0.35 : -0.15;
                const bayerOffsets = [bayerGainR + prnuPixel, bayerGainG + prnuPixel, bayerGainB + prnuPixel];

                for (let k = 0; k < 3; k++) {
                    const { srcIdx, c } = channels[k];
                    let val = copy[srcIdx + c];

                    const neighbors =
                        copy[srcIdx - w * 4 + c] +
                        copy[srcIdx + w * 4 + c] +
                        copy[srcIdx - 4 + c] +
                        copy[srcIdx + 4 + c];

                    if (sharp > 0) {
                        const avgN = neighbors * 0.25;
                        const detail = val - avgN;
                        const dampedDetail = Math.abs(detail) > 22 ? detail * 0.28 : detail;
                        val = val + dampedDetail * mix * 1.65;
                    }

                    if (edgeBlurMix > 0) {
                        const avgNeighbor = neighbors * 0.25;
                        val = val * (1 - edgeBlurMix) + avgNeighbor * edgeBlurMix;
                    }

                    const kelvinBias = c === 0 ? tempShift * 0.65 : (c === 2 ? -tempShift * 0.65 : tempShift * 0.1);
                    const channelNoiseBoost = c === 2 ? 1.18 : (c === 0 ? 1.04 : 0.84);
                    const gRand = (hash2D(x + k * 31, y + k * 17, temporalSeed + 701) + hash2D(x - k * 13, y + k * 29, temporalSeed + 911) - 1.0);
                    const noise = grain > 0
                        ? gRand * grain * 1.25 * shadowWeight * channelNoiseBoost + bayerOffsets[c]
                        : bayerOffsets[c];

                    rgbOut[k] = (val + toneShift + skinOrganicDelta + kelvinBias) * vignette + noise;
                }

                const avg = (rgbOut[0] + rgbOut[1] + rgbOut[2]) / 3;
                const vibranceBoost = 1 + hdrAmount * 0.10;
                for (let k = 0; k < 3; k++) {
                    let finalVal = avg + (rgbOut[k] - avg) * vibranceBoost;
                    data[idx + k] = finalVal < 0 ? 0 : (finalVal > 255 ? 255 : finalVal);
                }
            }
        }

        ctxTarget.putImageData(imageData, 0, 0);
        return imageData;
    }

    function drawSourceCover(ctxTarget, sourceEl, srcW, srcH, targetW, targetH, microAngleDeg = 0.06, microScale = 1.003) {
        const srcRatio = srcW / srcH;
        const dstRatio = targetW / targetH;
        let sx = 0, sy = 0, sw = srcW, sh = srcH;

        if (Math.abs(srcRatio - dstRatio) > 0.01) {
            if (srcRatio > dstRatio) {
                sw = Math.round(srcH * dstRatio);
                sx = Math.round((srcW - sw) / 2);
            } else {
                sh = Math.round(srcW / dstRatio);
                sy = Math.round((srcH - sh) / 2);
            }
        }

        const shakeX = (Math.random() - 0.5) * 0.4;
        const shakeY = (Math.random() - 0.5) * 0.4;
        ctxTarget.save();
        ctxTarget.translate(targetW / 2 + shakeX, targetH / 2 + shakeY);
        ctxTarget.rotate((microAngleDeg * Math.PI) / 180);
        ctxTarget.scale(microScale, microScale);
        ctxTarget.drawImage(sourceEl, sx, sy, sw, sh, -targetW / 2, -targetH / 2, targetW, targetH);
        ctxTarget.restore();
    }

    async function auditOriginalFile(file) {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const decoder = new TextDecoder('latin1');
        const sliceLen = Math.min(bytes.length, 65536);
        const headerStr = decoder.decode(bytes.subarray(0, sliceLen)).toLowerCase();

        const findings = [
            `Formato: ${file.type || 'image/*'}`,
            `Peso: ${(file.size / 1024).toFixed(0)} KB`
        ];

        const signatures = [
            { key: 'c2pa', label: 'Firma C2PA / Content Credentials' },
            { key: 'jumb', label: 'Contenedor JUMBF (Marca IA)' },
            { key: 'trainedalgorithmicmedia', label: 'IPTC TrainedAlgorithmicMedia' },
            { key: 'google', label: 'Metadato Google / Gemini' },
            { key: 'photoshop', label: 'Rastro Adobe / Editor' },
            { key: 'jfif', label: 'Cabecera JFIF genérica' }
        ];

        let detected = 0;
        for (const sig of signatures) {
            if (headerStr.includes(sig.key)) {
                findings.push(`⚠ ${sig.label}`);
                detected++;
            }
        }
        if (detected === 0) findings.push('Sin MakerNote Samsung ni EXIF');
        return findings;
    }

    function buildApp2IccSegment() {
        const encoder = new TextEncoder();
        const headerId = encoder.encode('ICC_PROFILE\0');
        const iccBody = new Uint8Array(128);
        const dv = new DataView(iccBody.buffer);
        dv.setUint32(0, 128);
        iccBody.set(encoder.encode('SEC '), 4);
        dv.setUint32(8, 0x02100000);
        iccBody.set(encoder.encode('mntr'), 12);
        iccBody.set(encoder.encode('RGB '), 16);
        iccBody.set(encoder.encode('XYZ '), 20);
        iccBody.set(encoder.encode('acsp'), 36);
        iccBody.set(encoder.encode('SEC '), 40);
        iccBody.set(encoder.encode('sRGB IEC61966-2.1'), 80);

        const payloadLen = headerId.length + 2 + iccBody.length;
        const segmentLen = payloadLen + 2;
        const seg = new Uint8Array(2 + segmentLen);
        seg[0] = 0xFF;
        seg[1] = 0xE2;
        seg[2] = (segmentLen >> 8) & 0xFF;
        seg[3] = segmentLen & 0xFF;
        seg.set(headerId, 4);
        seg[4 + headerId.length] = 1;
        seg[4 + headerId.length + 1] = 1;
        seg.set(iccBody, 4 + headerId.length + 2);
        return seg;
    }

    function createExifThumbnailBytes(sourceCanvas) {
        return new Promise(resolve => {
            const thumbCanvas = document.createElement('canvas');
            const isPortrait = sourceCanvas.height >= sourceCanvas.width;
            thumbCanvas.width = isPortrait ? 120 : 160;
            thumbCanvas.height = isPortrait ? 160 : 120;
            const tCtx = thumbCanvas.getContext('2d');
            tCtx.drawImage(sourceCanvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
            thumbCanvas.toBlob(async blob => {
                const buf = await blob.arrayBuffer();
                resolve({
                    bytes: new Uint8Array(buf),
                    w: thumbCanvas.width,
                    h: thumbCanvas.height
                });
            }, 'image/jpeg', 0.75);
        });
    }

    function injectSamsungS26UltraExif(jpegArrayBuffer, width, height, iso, shutterDenom, captureDate, thumbData, lensKey, gpsCfg) {
        const view = new DataView(jpegArrayBuffer);
        if (view.getUint16(0) !== 0xFFD8) return jpegArrayBuffer;

        const pad = n => String(n).padStart(2, '0');
        const exifDate = `${captureDate.getFullYear()}:${pad(captureDate.getMonth()+1)}:${pad(captureDate.getDate())} ${pad(captureDate.getHours())}:${pad(captureDate.getMinutes())}:${pad(captureDate.getSeconds())}`;
        const subSecStr = String(Math.floor(100 + Math.random() * 899));
        const uniqueIdHex = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('').toUpperCase();

        const makerNoteBytes = [
            0x53, 0x41, 0x4D, 0x53, 0x55, 0x4E, 0x47, 0x00,
            0x01, 0x00, 0x00, 0x02, 0x00, 0x01, 0x00, 0x04,
            0x00, 0x00, 0x00, 0x01, 0x01, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
        ];

        const lensCfg = lenses[lensKey];
        const encoder = new TextEncoder();

        const ifd0Entries = [];
        const exifIfdEntries = [];
        const gpsIfdEntries = [];
        const ifd1Entries = [];
        const dataArea = [];

        function pushDataBytes(uint8Arr) {
            const offset = dataArea.length;
            for (let i = 0; i < uint8Arr.length; i++) dataArea.push(uint8Arr[i]);
            if (dataArea.length % 2 !== 0) dataArea.push(0);
            return offset;
        }

        function addAscii(targetList, tag, str) {
            const encoded = encoder.encode(str + '\0');
            if (encoded.length <= 4) {
                const padded = new Uint8Array(4);
                padded.set(encoded);
                const val = ((padded[0] << 24) | (padded[1] << 16) | (padded[2] << 8) | padded[3]) >>> 0;
                targetList.push({ tag, type: 2, count: encoded.length, valueOrOffset: val, isOffset: false });
            } else {
                const offset = pushDataBytes(encoded);
                targetList.push({ tag, type: 2, count: encoded.length, valueOrOffset: offset, isOffset: true });
            }
        }

        function addByte4(targetList, tag, b0, b1, b2, b3) {
            const val = ((b0 << 24) | (b1 << 16) | (b2 << 8) | b3) >>> 0;
            targetList.push({ tag, type: 1, count: 4, valueOrOffset: val, isOffset: false });
        }

        function addUndefined(targetList, tag, arrBytes) {
            const u8 = new Uint8Array(arrBytes);
            if (u8.length <= 4) {
                const padded = new Uint8Array(4);
                padded.set(u8);
                const val = ((padded[0] << 24) | (padded[1] << 16) | (padded[2] << 8) | padded[3]) >>> 0;
                targetList.push({ tag, type: 7, count: u8.length, valueOrOffset: val, isOffset: false });
            } else {
                const offset = pushDataBytes(u8);
                targetList.push({ tag, type: 7, count: u8.length, valueOrOffset: offset, isOffset: true });
            }
        }

        function addShort(targetList, tag, val) {
            targetList.push({ tag, type: 3, count: 1, valueOrOffset: ((val & 0xFFFF) << 16) >>> 0, isOffset: false });
        }

        function addLong(targetList, tag, val) {
            targetList.push({ tag, type: 4, count: 1, valueOrOffset: val >>> 0, isOffset: false });
        }

        function addRational(targetList, tag, num, den) {
            const buf = new Uint8Array(8);
            const dv = new DataView(buf.buffer);
            dv.setUint32(0, num >>> 0, false);
            dv.setUint32(4, den >>> 0, false);
            const offset = pushDataBytes(buf);
            targetList.push({ tag, type: 5, count: 1, valueOrOffset: offset, isOffset: true });
        }

        function addSRational(targetList, tag, num, den) {
            const buf = new Uint8Array(8);
            const dv = new DataView(buf.buffer);
            dv.setInt32(0, num | 0, false);
            dv.setInt32(4, den | 0, false);
            const offset = pushDataBytes(buf);
            targetList.push({ tag, type: 10, count: 1, valueOrOffset: offset, isOffset: true });
        }

        function addGpsDMS(targetList, tag, decimalDeg) {
            const abs = Math.abs(decimalDeg);
            const deg = Math.floor(abs);
            const minFloat = (abs - deg) * 60;
            const min = Math.floor(minFloat);
            const secScaled = Math.round((minFloat - min) * 60 * 10000);
            const buf = new Uint8Array(24);
            const dv = new DataView(buf.buffer);
            dv.setUint32(0, deg >>> 0, false);
            dv.setUint32(4, 1, false);
            dv.setUint32(8, min >>> 0, false);
            dv.setUint32(12, 1, false);
            dv.setUint32(16, secScaled >>> 0, false);
            dv.setUint32(20, 10000, false);
            const offset = pushDataBytes(buf);
            targetList.push({ tag, type: 5, count: 3, valueOrOffset: offset, isOffset: true });
        }

        addAscii(ifd0Entries, 0x010F, 'samsung');
        addAscii(ifd0Entries, 0x0110, 'SM-S948B');
        addShort(ifd0Entries, 0x0112, 1);
        addRational(ifd0Entries, 0x011A, 72, 1);
        addRational(ifd0Entries, 0x011B, 72, 1);
        addShort(ifd0Entries, 0x0128, 2);
        addAscii(ifd0Entries, 0x0131, 'S948BXXU1AYB1');
        addAscii(ifd0Entries, 0x0132, exifDate);
        addShort(ifd0Entries, 0x0213, 1);
        addLong(ifd0Entries, 0x8769, 0);
        if (gpsCfg) addLong(ifd0Entries, 0x8825, 0);

        addRational(exifIfdEntries, 0x829A, 1, shutterDenom);
        addRational(exifIfdEntries, 0x829D, lensCfg.fNum, 10);
        addShort(exifIfdEntries, 0x8822, 2);
        addShort(exifIfdEntries, 0x8827, iso);
        addUndefined(exifIfdEntries, 0x9000, [0x30, 0x32, 0x32, 0x30]);
        addAscii(exifIfdEntries, 0x9003, exifDate);
        addAscii(exifIfdEntries, 0x9004, exifDate);
        addAscii(exifIfdEntries, 0x9010, '-03:00');
        addAscii(exifIfdEntries, 0x9011, '-03:00');
        addRational(exifIfdEntries, 0x9201, Math.round(Math.log2(shutterDenom) * 100), 100);
        addRational(exifIfdEntries, 0x9202, Math.round(2 * Math.log2(lensCfg.fNum / 10) * 100), 100);
        addSRational(exifIfdEntries, 0x9204, 0, 10);
        addRational(exifIfdEntries, 0x9205, lensCfg.fNum, 10);
        addShort(exifIfdEntries, 0x9207, 2);
        addShort(exifIfdEntries, 0x9209, 0);
        addRational(exifIfdEntries, 0x920A, lensCfg.focalRealNum, 100);
        addUndefined(exifIfdEntries, 0x927C, makerNoteBytes);
        addAscii(exifIfdEntries, 0x9290, subSecStr);
        addAscii(exifIfdEntries, 0x9291, subSecStr);
        addAscii(exifIfdEntries, 0x9292, subSecStr);
        addUndefined(exifIfdEntries, 0xA000, [0x30, 0x31, 0x30, 0x30]);
        addShort(exifIfdEntries, 0xA001, 1);
        addLong(exifIfdEntries, 0xA002, width);
        addLong(exifIfdEntries, 0xA003, height);
        addShort(exifIfdEntries, 0xA217, 2);
        addShort(exifIfdEntries, 0xA401, 0);
        addShort(exifIfdEntries, 0xA402, 0);
        addShort(exifIfdEntries, 0xA403, 0);
        addRational(exifIfdEntries, 0xA404, 100, 100);
        addShort(exifIfdEntries, 0xA405, lensCfg.focal35);
        addShort(exifIfdEntries, 0xA406, 0);
        addAscii(exifIfdEntries, 0xA420, uniqueIdHex);
        addAscii(exifIfdEntries, 0xA433, 'samsung');
        addAscii(exifIfdEntries, 0xA434, lensCfg.modelName);

        if (gpsCfg) {
            addByte4(gpsIfdEntries, 0x0000, 2, 2, 0, 0);
            addAscii(gpsIfdEntries, 0x0001, gpsCfg.lat >= 0 ? 'N' : 'S');
            addGpsDMS(gpsIfdEntries, 0x0002, gpsCfg.lat);
            addAscii(gpsIfdEntries, 0x0003, gpsCfg.lon >= 0 ? 'E' : 'W');
            addGpsDMS(gpsIfdEntries, 0x0004, gpsCfg.lon);
            gpsIfdEntries.push({ tag: 0x0005, type: 1, count: 1, valueOrOffset: 0, isOffset: false });
            addRational(gpsIfdEntries, 0x0006, gpsCfg.alt, 1);
        }

        addShort(ifd1Entries, 0x0103, 6);
        addRational(ifd1Entries, 0x011A, 72, 1);
        addRational(ifd1Entries, 0x011B, 72, 1);
        addShort(ifd1Entries, 0x0128, 2);
        addLong(ifd1Entries, 0x0201, 0);
        addLong(ifd1Entries, 0x0202, thumbData.bytes.length);

        ifd0Entries.sort((a, b) => a.tag - b.tag);
        exifIfdEntries.sort((a, b) => a.tag - b.tag);
        gpsIfdEntries.sort((a, b) => a.tag - b.tag);
        ifd1Entries.sort((a, b) => a.tag - b.tag);

        const ifd0Offset = 8;
        const ifd0Size = 2 + ifd0Entries.length * 12 + 4;
        const exifIfdOffset = ifd0Offset + ifd0Size;
        const exifIfdSize = 2 + exifIfdEntries.length * 12 + 4;
        const gpsIfdOffset = exifIfdOffset + exifIfdSize;
        const gpsIfdSize = gpsCfg ? (2 + gpsIfdEntries.length * 12 + 4) : 0;
        const ifd1Offset = gpsIfdOffset + gpsIfdSize;
        const ifd1Size = 2 + ifd1Entries.length * 12 + 4;
        const dataAreaOffset = ifd1Offset + ifd1Size;
        const thumbOffset = dataAreaOffset + dataArea.length;

        for (let entry of ifd0Entries) {
            if (entry.tag === 0x8769) entry.valueOrOffset = exifIfdOffset;
            if (entry.tag === 0x8825 && gpsCfg) entry.valueOrOffset = gpsIfdOffset;
        }
        for (let entry of ifd1Entries) {
            if (entry.tag === 0x0201) entry.valueOrOffset = thumbOffset;
        }

        const tiffTotalLen = thumbOffset + thumbData.bytes.length;
        const tiffBuf = new Uint8Array(tiffTotalLen);
        const tiffView = new DataView(tiffBuf.buffer);

        tiffBuf[0] = 0x4D;
        tiffBuf[1] = 0x4D;
        tiffView.setUint16(2, 0x002A, false);
        tiffView.setUint32(4, ifd0Offset, false);

        function writeIfdAt(offset, entries, nextIfdOffset) {
            tiffView.setUint16(offset, entries.length, false);
            let pos = offset + 2;
            for (let e of entries) {
                tiffView.setUint16(pos, e.tag, false);
                tiffView.setUint16(pos + 2, e.type, false);
                tiffView.setUint32(pos + 4, e.count, false);
                const finalVal = e.isOffset ? (dataAreaOffset + e.valueOrOffset) : e.valueOrOffset;
                tiffView.setUint32(pos + 8, finalVal >>> 0, false);
                pos += 12;
            }
            tiffView.setUint32(pos, nextIfdOffset >>> 0, false);
        }

        writeIfdAt(ifd0Offset, ifd0Entries, ifd1Offset);
        writeIfdAt(exifIfdOffset, exifIfdEntries, 0);
        if (gpsCfg) writeIfdAt(gpsIfdOffset, gpsIfdEntries, 0);
        writeIfdAt(ifd1Offset, ifd1Entries, 0);

        tiffBuf.set(dataArea, dataAreaOffset);
        tiffBuf.set(thumbData.bytes, thumbOffset);

        const exifHeader = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);
        const app1PayloadLen = exifHeader.length + tiffBuf.length;
        const app1SegmentLen = app1PayloadLen + 2;
        const app1Segment = new Uint8Array(2 + app1SegmentLen);
        app1Segment[0] = 0xFF;
        app1Segment[1] = 0xE1;
        app1Segment[2] = (app1SegmentLen >> 8) & 0xFF;
        app1Segment[3] = app1SegmentLen & 0xFF;
        app1Segment.set(exifHeader, 4);
        app1Segment.set(tiffBuf, 4 + exifHeader.length);

        const app2IccSegment = buildApp2IccSegment();

        let bodyStart = 2;
        if (view.getUint16(2) === 0xFFE0) {
            const app0Len = view.getUint16(4);
            bodyStart = 4 + app0Len;
        }

        const restOfJpeg = new Uint8Array(jpegArrayBuffer, bodyStart);
        const finalBuffer = new Uint8Array(2 + app1Segment.length + app2IccSegment.length + restOfJpeg.length);
        finalBuffer[0] = 0xFF;
        finalBuffer[1] = 0xD8;
        finalBuffer.set(app1Segment, 2);
        finalBuffer.set(app2IccSegment, 2 + app1Segment.length);
        finalBuffer.set(restOfJpeg, 2 + app1Segment.length + app2IccSegment.length);

        return finalBuffer.buffer;
    }

    function createZipBlob(filesArray) {
        const crcTable = new Uint32Array(256);
        for (let n = 0; n < 256; n++) {
            let c = n;
            for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
            crcTable[n] = c;
        }
        function crc32(uint8) {
            let c = 0 ^ (-1);
            for (let i = 0; i < uint8.length; i++) c = (c >>> 8) ^ crcTable[(c ^ uint8[i]) & 0xFF];
            return (c ^ (-1)) >>> 0;
        }

        const encoder = new TextEncoder();
        const localChunks = [];
        const centralChunks = [];
        let offset = 0;

        for (const f of filesArray) {
            const nameBytes = encoder.encode(f.name);
            const dataBytes = new Uint8Array(f.buffer);
            const crc = crc32(dataBytes);

            const localHeader = new ArrayBuffer(30 + nameBytes.length);
            const lv = new DataView(localHeader);
            lv.setUint32(0, 0x04034b50, true);
            lv.setUint16(4, 20, true);
            lv.setUint32(14, crc, true);
            lv.setUint32(18, dataBytes.length, true);
            lv.setUint32(22, dataBytes.length, true);
            lv.setUint16(26, nameBytes.length, true);
            new Uint8Array(localHeader, 30).set(nameBytes);

            localChunks.push(new Uint8Array(localHeader), dataBytes);

            const centralHeader = new ArrayBuffer(46 + nameBytes.length);
            const cv = new DataView(centralHeader);
            cv.setUint32(0, 0x02014b50, true);
            cv.setUint16(4, 20, true);
            cv.setUint16(6, 20, true);
            cv.setUint32(16, crc, true);
            cv.setUint32(20, dataBytes.length, true);
            cv.setUint32(24, dataBytes.length, true);
            cv.setUint16(28, nameBytes.length, true);
            cv.setUint32(42, offset, true);
            new Uint8Array(centralHeader, 46).set(nameBytes);

            centralChunks.push(new Uint8Array(centralHeader));
            offset += localHeader.byteLength + dataBytes.length;
        }

        const centralSize = centralChunks.reduce((acc, c) => acc + c.length, 0);
        const eocd = new ArrayBuffer(22);
        const ev = new DataView(eocd);
        ev.setUint32(0, 0x06054b50, true);
        ev.setUint16(8, filesArray.length, true);
        ev.setUint16(10, filesArray.length, true);
        ev.setUint32(12, centralSize, true);
        ev.setUint32(16, offset, true);

        return new Blob([...localChunks, ...centralChunks, new Uint8Array(eocd)], { type: 'application/zip' });
    }

    return {
        lenses,
        gpsLocations,
        presets,
        applyProVisualPixelPipeline,
        drawSourceCover,
        auditOriginalFile,
        createExifThumbnailBytes,
        injectSamsungS26UltraExif,
        createZipBlob
    };
})();