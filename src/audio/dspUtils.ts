import type { AudioMetrics, SpectralNoiseProfile } from '../types/audio';

export const MIN_DB = -96;

export function linearToDb(value: number): number {
  if (value <= 1e-6) return MIN_DB;
  return Math.max(MIN_DB, 20 * Math.log10(value));
}

export function dbToLinear(db: number): number {
  if (db <= MIN_DB) return 0;
  return Math.pow(10, db / 20);
}

/**
 * Simple radix-2 Cooley-Tukey FFT (in-place) for spectral noise reduction.
 */
export function fft(real: Float32Array, imag: Float32Array, inverse = false): void {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      let tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      let ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angle = ((inverse ? 2 : -2) * Math.PI) / len;
    const wLenReal = Math.cos(angle);
    const wLenImag = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfLen; k++) {
        const uReal = real[i + k];
        const uImag = imag[i + k];
        const vReal = real[i + k + halfLen] * wReal - imag[i + k + halfLen] * wImag;
        const vImag = real[i + k + halfLen] * wImag + imag[i + k + halfLen] * wReal;

        real[i + k] = uReal + vReal;
        imag[i + k] = uImag + vImag;
        real[i + k + halfLen] = uReal - vReal;
        imag[i + k + halfLen] = uImag - vImag;

        const nextWReal = wReal * wLenReal - wImag * wLenImag;
        wImag = wReal * wLenImag + wImag * wLenReal;
        wReal = nextWReal;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      real[i] /= n;
      imag[i] /= n;
    }
  }
}

function createHannWindow(size: number): Float32Array {
  const win = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
  }
  return win;
}

/**
 * Capture a spectral noise profile from a selected time region (AU "捕捉噪声打印").
 */
export function captureNoiseProfile(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
  fftSize = 1024
): SpectralNoiseProfile {
  const sr = buffer.sampleRate;
  const startSample = Math.max(0, Math.floor(startSec * sr));
  const endSample = Math.min(buffer.length, Math.floor(endSec * sr));
  const data = buffer.getChannelData(0);

  const halfBins = fftSize / 2 + 1;
  const avgMag = new Float32Array(halfBins);
  const win = createHannWindow(fftSize);
  const hop = fftSize / 4;
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  let frames = 0;
  for (let pos = startSample; pos + fftSize <= endSample; pos += hop) {
    for (let i = 0; i < fftSize; i++) {
      real[i] = data[pos + i] * win[i];
      imag[i] = 0;
    }
    fft(real, imag, false);
    for (let k = 0; k < halfBins; k++) {
      avgMag[k] += Math.hypot(real[k], imag[k]);
    }
    frames++;
  }

  if (frames > 0) {
    for (let k = 0; k < halfBins; k++) {
      avgMag[k] /= frames;
    }
  }

  return {
    magnitudes: avgMag,
    fftSize,
    sampleRate: sr,
    sourceLabel: `${startSec.toFixed(2)}s - ${endSec.toFixed(2)}s`,
  };
}

/**
 * Automatically estimate a noise profile from the quietest 10% frames in the buffer.
 */
export function estimateAutoNoiseProfile(buffer: AudioBuffer, fftSize = 1024): SpectralNoiseProfile {
  const data = buffer.getChannelData(0);
  const hop = fftSize / 2;
  const halfBins = fftSize / 2 + 1;
  const win = createHannWindow(fftSize);

  const frameEnergies: { pos: number; energy: number }[] = [];
  for (let pos = 0; pos + fftSize <= data.length; pos += hop) {
    let e = 0;
    for (let i = 0; i < fftSize; i++) {
      const s = data[pos + i];
      e += s * s;
    }
    frameEnergies.push({ pos, energy: e / fftSize });
  }

  frameEnergies.sort((a, b) => a.energy - b.energy);
  const count = Math.max(1, Math.min(20, Math.floor(frameEnergies.length * 0.1)));

  const avgMag = new Float32Array(halfBins);
  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);

  for (let f = 0; f < count; f++) {
    const pos = frameEnergies[f].pos;
    for (let i = 0; i < fftSize; i++) {
      real[i] = data[pos + i] * win[i];
      imag[i] = 0;
    }
    fft(real, imag, false);
    for (let k = 0; k < halfBins; k++) {
      avgMag[k] += Math.hypot(real[k], imag[k]);
    }
  }

  for (let k = 0; k < halfBins; k++) {
    avgMag[k] /= count;
  }

  return {
    magnitudes: avgMag,
    fftSize,
    sampleRate: buffer.sampleRate,
    sourceLabel: '自动采样底噪',
  };
}

/**
 * Spectral subtraction denoising (STFT overlap-add with smooth Wiener-like gain floor).
 */
export function applySpectralDenoise(
  input: Float32Array,
  profile: SpectralNoiseProfile,
  reductionDb: number,
  sensitivity: number
): Float32Array {
  const fftSize = profile.fftSize;
  const hop = fftSize / 4;
  const halfBins = fftSize / 2 + 1;
  const win = createHannWindow(fftSize);

  const output = new Float32Array(input.length);
  const norm = new Float32Array(input.length);

  const real = new Float32Array(fftSize);
  const imag = new Float32Array(fftSize);
  const prevGain = new Float32Array(halfBins).fill(1);

  const minGain = dbToLinear(-Math.abs(reductionDb));
  const noiseMags = profile.magnitudes;

  for (let pos = 0; pos < input.length; pos += hop) {
    for (let i = 0; i < fftSize; i++) {
      const idx = pos + i;
      real[i] = (idx < input.length ? input[idx] : 0) * win[i];
      imag[i] = 0;
    }

    fft(real, imag, false);

    for (let k = 0; k < halfBins; k++) {
      const mag = Math.hypot(real[k], imag[k]);
      const noiseEst = noiseMags[k] * sensitivity;

      let targetGain = 1.0;
      if (mag > 1e-8) {
        // Smooth spectral Wiener-style attenuation
        const ratio = noiseEst / mag;
        const cleanMag = Math.max(0, 1 - ratio * ratio);
        targetGain = Math.max(minGain, Math.min(1, cleanMag));
      } else {
        targetGain = minGain;
      }

      // Temporal smoothing to avoid musical noise artifacts
      const smoothGain = prevGain[k] * 0.45 + targetGain * 0.55;
      prevGain[k] = smoothGain;

      real[k] *= smoothGain;
      imag[k] *= smoothGain;
      if (k > 0 && k < halfBins - 1) {
        const sym = fftSize - k;
        real[sym] *= smoothGain;
        imag[sym] *= smoothGain;
      }
    }

    fft(real, imag, true);

    for (let i = 0; i < fftSize; i++) {
      const idx = pos + i;
      if (idx < input.length) {
        const w = win[i];
        output[idx] += real[i] * w;
        norm[idx] += w * w;
      }
    }
  }

  for (let i = 0; i < input.length; i++) {
    if (norm[i] > 1e-6) {
      output[i] /= norm[i];
    }
  }

  return output;
}

/**
 * Smooth envelope Noise Gate.
 */
export function applyNoiseGate(
  input: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  attackMs: number,
  releaseMs: number,
  rangeDb: number
): Float32Array {
  const output = new Float32Array(input.length);
  const threshold = dbToLinear(thresholdDb);
  const minGain = dbToLinear(rangeDb);

  const attackCoeff = Math.exp(-1 / Math.max(1, (attackMs / 1000) * sampleRate));
  const releaseCoeff = Math.exp(-1 / Math.max(1, (releaseMs / 1000) * sampleRate));
  const envCoeff = Math.exp(-1 / Math.max(1, 0.01 * sampleRate));
  const holdSamples = Math.floor(0.04 * sampleRate); // 40ms hold prevents chatter

  let env = 0;
  let gain = minGain;
  let holdCounter = 0;

  for (let i = 0; i < input.length; i++) {
    const absVal = Math.abs(input[i]);
    env = env * envCoeff + absVal * (1 - envCoeff);

    let targetGain = minGain;
    if (env >= threshold) {
      targetGain = 1.0;
      holdCounter = holdSamples;
    } else if (holdCounter > 0) {
      targetGain = 1.0;
      holdCounter--;
    }

    if (targetGain > gain) {
      gain = targetGain + attackCoeff * (gain - targetGain);
    } else {
      gain = targetGain + releaseCoeff * (gain - targetGain);
    }

    output[i] = input[i] * gain;
  }

  return output;
}

/**
 * Split-band De-Esser targeting sibilance (4.5kHz - 9.5kHz).
 */
export function applyDeEsser(
  input: Float32Array,
  sampleRate: number,
  centerFreq: number,
  thresholdDb: number,
  maxReductionDb: number
): Float32Array {
  const output = new Float32Array(input.length);

  // Simple 2nd-order bandpass filter to extract sibilant band
  const omega = (2 * Math.PI * centerFreq) / sampleRate;
  const sinW = Math.sin(omega);
  const cosW = Math.cos(omega);
  const q = 2.0;
  const alpha = sinW / (2 * q);

  const b0 = alpha;
  const b1 = 0;
  const b2 = -alpha;
  const a0 = 1 + alpha;
  const a1 = -2 * cosW;
  const a2 = 1 - alpha;

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  let env = 0;
  const attack = Math.exp(-1 / (0.002 * sampleRate));
  const release = Math.exp(-1 / (0.05 * sampleRate));

  const threshold = dbToLinear(thresholdDb);
  const minGain = dbToLinear(-Math.abs(maxReductionDb));

  for (let i = 0; i < input.length; i++) {
    const x0 = input[i];
    const sib = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1; x1 = x0;
    y2 = y1; y1 = sib;

    const absSib = Math.abs(sib);
    env = absSib > env
      ? absSib + attack * (env - absSib)
      : absSib + release * (env - absSib);

    let gain = 1.0;
    if (env > threshold && env > 1e-7) {
      const overRatio = threshold / env;
      // Soft knee sibilance attenuation
      gain = Math.max(minGain, Math.pow(overRatio, 0.75));
    }

    // Attenuate mainly the sibilant band so vocal body remains untouched
    output[i] = (x0 - sib) + sib * gain;
  }

  return output;
}

/**
 * Analyze an AudioBuffer and compute Peak, RMS, approx Integrated LUFS, Noise Floor, SNR, Clipping.
 */
export function analyzeAudioBuffer(buffer: AudioBuffer): AudioMetrics {
  const sr = buffer.sampleRate;
  const channels = buffer.numberOfChannels;
  const length = buffer.length;

  let peak = 0;
  let sumSq = 0;
  let clippingSamples = 0;

  // Compute block RMS (50ms blocks) for Noise Floor and gated LUFS approximation
  const blockSize = Math.max(1, Math.floor(sr * 0.05));
  const blockEnergies: number[] = [];

  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      const s = data[i];
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
      if (abs >= 0.999) clippingSamples++;
      sumSq += s * s;
    }
  }

  const ch0 = buffer.getChannelData(0);
  for (let pos = 0; pos + blockSize <= length; pos += blockSize) {
    let e = 0;
    for (let i = 0; i < blockSize; i++) {
      const s = ch0[pos + i];
      e += s * s;
    }
    blockEnergies.push(e / blockSize);
  }

  const totalSamples = Math.max(1, length * channels);
  const rms = Math.sqrt(sumSq / totalSamples);
  const peakDb = linearToDb(peak);
  const rmsDb = linearToDb(rms);

  // Estimate noise floor from 10th percentile of 50ms block energies
  let noiseFloorDb = MIN_DB;
  let lufs = MIN_DB;

  if (blockEnergies.length > 0) {
    const sorted = [...blockEnergies].sort((a, b) => a - b);
    const p10 = sorted[Math.floor(sorted.length * 0.1)] || 0;
    noiseFloorDb = linearToDb(Math.sqrt(p10));

    // ITU-R BS.1770 style gated loudness approximation (-70 LUFS absolute gate, -10 dB relative gate)
    const absGate = Math.pow(10, (-70 + 0.691) / 10);
    const aboveAbs = blockEnergies.filter((e) => e > absGate);
    if (aboveAbs.length > 0) {
      const avgAbs = aboveAbs.reduce((a, b) => a + b, 0) / aboveAbs.length;
      const relGate = avgAbs * 0.1; // -10 dB
      const aboveRel = aboveAbs.filter((e) => e > relGate);
      const meanE = aboveRel.length > 0
        ? aboveRel.reduce((a, b) => a + b, 0) / aboveRel.length
        : avgAbs;
      lufs = Math.max(MIN_DB, -0.691 + 10 * Math.log10(Math.max(1e-12, meanE)));
    }
  }

  const snrDb = Math.max(0, rmsDb - noiseFloorDb);

  return {
    peakDb,
    rmsDb,
    lufs,
    noiseFloorDb,
    snrDb,
    clippingSamples,
    duration: buffer.duration,
    sampleRate: sr,
    channels,
  };
}

/**
 * Trim leading and trailing silence below thresholdDb, preserving small padding.
 */
export function trimSilenceBuffer(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  thresholdDb = -45,
  padSec = 0.08
): AudioBuffer {
  const threshold = dbToLinear(thresholdDb);
  const ch0 = buffer.getChannelData(0);
  const len = buffer.length;
  const sr = buffer.sampleRate;

  let start = 0;
  while (start < len && Math.abs(ch0[start]) < threshold) {
    start++;
  }

  let end = len - 1;
  while (end > start && Math.abs(ch0[end]) < threshold) {
    end--;
  }

  if (end <= start) return buffer;

  const padSamples = Math.floor(padSec * sr);
  const trimStart = Math.max(0, start - padSamples);
  const trimEnd = Math.min(len, end + padSamples);
  const newLen = Math.max(1, trimEnd - trimStart);

  const out = ctx.createBuffer(buffer.numberOfChannels, newLen, sr);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.getChannelData(c).set(buffer.getChannelData(c).subarray(trimStart, trimEnd));
  }
  return out;
}

/**
 * Crop buffer to [startSec, endSec].
 */
export function cropAudioBuffer(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  startSec: number,
  endSec: number
): AudioBuffer {
  const sr = buffer.sampleRate;
  const start = Math.max(0, Math.floor(startSec * sr));
  const end = Math.min(buffer.length, Math.floor(endSec * sr));
  const newLen = Math.max(1, end - start);

  const out = ctx.createBuffer(buffer.numberOfChannels, newLen, sr);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.getChannelData(c).set(buffer.getChannelData(c).subarray(start, end));
  }
  return out;
}

/**
 * Encode AudioBuffer into a lossless WAV Blob (16-bit or 24-bit PCM).
 */
export function encodeWavBlob(buffer: AudioBuffer, bitDepth: 16 | 24 = 16): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = bitDepth / 8;
  const numFrames = buffer.length;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, channels[c][i]));
      if (bitDepth === 16) {
        const s16 = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
        view.setInt16(offset, Math.round(s16), true);
        offset += 2;
      } else {
        const s24 = Math.round(sample < 0 ? sample * 0x800000 : sample * 0x7fffff);
        view.setUint8(offset, s24 & 0xff);
        view.setUint8(offset + 1, (s24 >> 8) & 0xff);
        view.setUint8(offset + 2, (s24 >> 16) & 0xff);
        offset += 3;
      }
    }
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

/**
 * Generate a realistic synthetic voiceover test clip (speech formants + room hiss + sibilance)
 * so users can test waveform, spectrum, and AU optimization immediately even before plugging in a mic.
 */
export function generateDemoVoiceBuffer(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate || 48000;
  const duration = 5.0;
  const length = Math.floor(sr * duration);
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);

  // Syllable envelopes simulating spoken phrases with pauses (great for testing Noise Gate & Denoise!)
  const syllables = [
    { start: 0.45, end: 0.78, f0: 145, amp: 0.36, sib: false },
    { start: 0.85, end: 1.25, f0: 162, amp: 0.48, sib: true },
    { start: 1.35, end: 1.65, f0: 138, amp: 0.30, sib: false },
    { start: 2.15, end: 2.55, f0: 155, amp: 0.55, sib: false },
    { start: 2.65, end: 3.10, f0: 170, amp: 0.42, sib: true },
    { start: 3.25, end: 3.70, f0: 140, amp: 0.50, sib: false },
    { start: 3.82, end: 4.25, f0: 132, amp: 0.38, sib: false },
  ];

  let phase = 0;
  let lowRumblePhase = 0;

  for (let i = 0; i < length; i++) {
    const t = i / sr;

    // Room floor noise + 50Hz AC hum (for testing AU denoise & high-pass!)
    const white = (Math.random() * 2 - 1) * 0.018;
    lowRumblePhase += (2 * Math.PI * 50) / sr;
    const hum = Math.sin(lowRumblePhase) * 0.014;

    let voice = 0;
    for (const s of syllables) {
      if (t >= s.start && t <= s.end) {
        const local = (t - s.start) / (s.end - s.start);
        const env = Math.sin(Math.PI * local) * s.amp;
        const pitch = s.f0 * (1 + 0.06 * Math.sin(2 * Math.PI * 3 * local));
        phase += (2 * Math.PI * pitch) / sr;
        // Rich vocal harmonics (fundamental + formants)
        voice += env * (
          0.55 * Math.sin(phase) +
          0.32 * Math.sin(phase * 2) +
          0.22 * Math.sin(phase * 3) +
          0.14 * Math.sin(phase * 5) +
          0.08 * Math.sin(phase * 8)
        );
        if (s.sib && local > 0.65) {
          // High-frequency sibilance burst ("s/sh")
          voice += (Math.random() * 2 - 1) * 0.18 * env;
        }
      }
    }

    data[i] = Math.max(-0.98, Math.min(0.98, voice + white + hum));
  }

  return buffer;
}

/**
 * Synthesize a realistic studio reverb impulse response (IR) for Web Audio ConvolverNode.
 * Models early reflections + exponentially decaying velvet/gaussian tail with damping.
 */
export function createReverbImpulseResponse(
  ctx: BaseAudioContext,
  decaySec: number,
  roomType: 'studio' | 'vocal-booth' | 'hall' | 'cinema'
): AudioBuffer {
  const sr = ctx.sampleRate;
  const duration = Math.max(0.15, Math.min(5.0, decaySec));
  const length = Math.floor(sr * duration);
  const ir = ctx.createBuffer(2, length, sr);

  // Room-specific early reflection timing (in ms) and density
  const roomConfig = {
    'vocal-booth': { earlyMs: [4, 9, 14, 19], earlyGain: 0.42, curve: 3.4 },
    studio: { earlyMs: [7, 13, 21, 29, 38], earlyGain: 0.5, curve: 2.8 },
    hall: { earlyMs: [15, 27, 41, 58, 76, 95], earlyGain: 0.58, curve: 2.2 },
    cinema: { earlyMs: [18, 34, 52, 74, 102, 130], earlyGain: 0.65, curve: 1.9 },
  }[roomType];

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);

    // Diffuse exponentially decaying tail
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const decay = Math.pow(1 - t, roomConfig.curve);
      const noise = Math.random() * 2 - 1;
      // Smooth attack fade-in over first 8ms to avoid harsh impulse click
      const fadeIn = Math.min(1, i / Math.max(1, sr * 0.008));
      data[i] = noise * decay * fadeIn * 0.45;
    }

    // Add distinct early reflections for realistic room spatial depth
    roomConfig.earlyMs.forEach((ms, idx) => {
      const jitter = ch === 1 ? 1.5 : 0; // subtle stereo width
      const sampleIdx = Math.floor(((ms + jitter) / 1000) * sr);
      if (sampleIdx < length) {
        const amp = roomConfig.earlyGain * Math.pow(0.76, idx);
        data[sampleIdx] += (idx % 2 === 0 ? 1 : -1) * amp;
      }
    });
  }

  return ir;
}

