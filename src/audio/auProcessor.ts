import type { AuEffectParams, EqBand, PresetDefinition, SpectralNoiseProfile } from '../types/audio';
import {
  analyzeAudioBuffer,
  applyDeEsser,
  applyNoiseGate,
  applySpectralDenoise,
  createReverbImpulseResponse,
  dbToLinear,
  estimateAutoNoiseProfile,
} from './dspUtils';

export function createDefaultEqBands(): EqBand[] {
  return [
    { id: 'low', label: '低频厚度', type: 'lowshelf', frequency: 120, gain: 0, q: 0.7 },
    { id: 'mud', label: '去闷浊', type: 'peaking', frequency: 280, gain: 0, q: 1.4 },
    { id: 'mid', label: '人声核心', type: 'peaking', frequency: 1200, gain: 0, q: 1.0 },
    { id: 'presence', label: '清晰度', type: 'peaking', frequency: 3500, gain: 0, q: 1.2 },
    { id: 'air', label: '空气感', type: 'highshelf', frequency: 10000, gain: 0, q: 0.7 },
  ];
}

export function createDefaultParams(): AuEffectParams {
  return {
    bypassAll: false,
    denoise: {
      enabled: true,
      reductionDb: 12,
      sensitivity: 1.15,
      autoFloor: true,
    },
    noiseGate: {
      enabled: true,
      thresholdDb: -46,
      attackMs: 8,
      releaseMs: 140,
      rangeDb: -36,
    },
    highPass: {
      enabled: true,
      frequency: 85,
    },
    eq: {
      enabled: true,
      bands: [
        { id: 'low', label: '低频厚度', type: 'lowshelf', frequency: 120, gain: 1.5, q: 0.7 },
        { id: 'mud', label: '去闷浊', type: 'peaking', frequency: 280, gain: -2.5, q: 1.4 },
        { id: 'mid', label: '人声核心', type: 'peaking', frequency: 1200, gain: 0.5, q: 1.0 },
        { id: 'presence', label: '清晰度', type: 'peaking', frequency: 3500, gain: 2.5, q: 1.2 },
        { id: 'air', label: '空气感', type: 'highshelf', frequency: 10000, gain: 1.5, q: 0.7 },
      ],
    },
    deEsser: {
      enabled: true,
      frequency: 6800,
      thresholdDb: -26,
      reductionDb: 6,
    },
    compressor: {
      enabled: true,
      thresholdDb: -20,
      ratio: 3.5,
      attackMs: 8,
      releaseMs: 120,
      kneeDb: 8,
      makeupGainDb: 3.0,
    },
    reverb: {
      enabled: false,
      roomType: 'studio',
      mix: 0.14,
      decaySec: 0.85,
      preDelayMs: 18,
      dampingHz: 5200,
    },
    normalize: {
      enabled: true,
      mode: 'lufs',
      targetPeakDb: -1.0,
      targetLufs: -16.0,
      limiterCeilingDb: -0.5,
    },
  };
}

export const AU_PRESETS: PresetDefinition[] = [
  {
    id: 'broadcast',
    name: '播音配音',
    subtitle: '均衡清晰 · -16 LUFS 标准',
    params: createDefaultParams(),
  },
  {
    id: 'raw',
    name: '原始干声',
    subtitle: '直通无处理 (Bypass)',
    params: {
      ...createDefaultParams(),
      bypassAll: true,
      denoise: { enabled: false, reductionDb: 0, sensitivity: 1.0, autoFloor: true },
      noiseGate: { enabled: false, thresholdDb: -50, attackMs: 10, releaseMs: 120, rangeDb: -30 },
      highPass: { enabled: false, frequency: 80 },
      eq: { enabled: false, bands: createDefaultEqBands() },
      deEsser: { enabled: false, frequency: 6800, thresholdDb: -24, reductionDb: 4 },
      compressor: { enabled: false, thresholdDb: -18, ratio: 2.5, attackMs: 10, releaseMs: 120, kneeDb: 6, makeupGainDb: 0 },
      reverb: { enabled: false, roomType: 'studio', mix: 0.12, decaySec: 0.8, preDelayMs: 15, dampingHz: 5000 },
      normalize: { enabled: false, mode: 'peak', targetPeakDb: -1.0, targetLufs: -16, limiterCeilingDb: -0.5 },
    },
  },
  {
    id: 'warm-male',
    name: '磁性男声',
    subtitle: '增强低频磁性 · 去浑浊',
    params: {
      ...createDefaultParams(),
      highPass: { enabled: true, frequency: 75 },
      eq: {
        enabled: true,
        bands: [
          { id: 'low', label: '低频厚度', type: 'lowshelf', frequency: 115, gain: 3.5, q: 0.7 },
          { id: 'mud', label: '去闷浊', type: 'peaking', frequency: 300, gain: -3.5, q: 1.5 },
          { id: 'mid', label: '人声核心', type: 'peaking', frequency: 1000, gain: -0.5, q: 1.0 },
          { id: 'presence', label: '清晰度', type: 'peaking', frequency: 3200, gain: 2.5, q: 1.2 },
          { id: 'air', label: '空气感', type: 'highshelf', frequency: 10500, gain: 1.0, q: 0.7 },
        ],
      },
      deEsser: { enabled: true, frequency: 6200, thresholdDb: -25, reductionDb: 5 },
      compressor: { enabled: true, thresholdDb: -21, ratio: 4.0, attackMs: 10, releaseMs: 150, kneeDb: 10, makeupGainDb: 3.5 },
    },
  },
  {
    id: 'bright-female',
    name: '清亮女声',
    subtitle: '通透明亮 · 柔化齿音',
    params: {
      ...createDefaultParams(),
      highPass: { enabled: true, frequency: 110 },
      eq: {
        enabled: true,
        bands: [
          { id: 'low', label: '低频厚度', type: 'lowshelf', frequency: 140, gain: 0.5, q: 0.7 },
          { id: 'mud', label: '去闷浊', type: 'peaking', frequency: 260, gain: -2.0, q: 1.4 },
          { id: 'mid', label: '人声核心', type: 'peaking', frequency: 1400, gain: 1.0, q: 1.0 },
          { id: 'presence', label: '清晰度', type: 'peaking', frequency: 4000, gain: 3.0, q: 1.2 },
          { id: 'air', label: '空气感', type: 'highshelf', frequency: 11000, gain: 2.5, q: 0.7 },
        ],
      },
      deEsser: { enabled: true, frequency: 7400, thresholdDb: -28, reductionDb: 8 },
      compressor: { enabled: true, thresholdDb: -19, ratio: 3.2, attackMs: 6, releaseMs: 110, kneeDb: 8, makeupGainDb: 2.5 },
    },
  },
  {
    id: 'short-video',
    name: '短视频/B站',
    subtitle: '高响度 -14 LUFS · 紧实有力',
    params: {
      ...createDefaultParams(),
      highPass: { enabled: true, frequency: 95 },
      eq: {
        enabled: true,
        bands: [
          { id: 'low', label: '低频厚度', type: 'lowshelf', frequency: 125, gain: 2.0, q: 0.7 },
          { id: 'mud', label: '去闷浊', type: 'peaking', frequency: 280, gain: -3.0, q: 1.5 },
          { id: 'mid', label: '人声核心', type: 'peaking', frequency: 1500, gain: 1.5, q: 1.1 },
          { id: 'presence', label: '清晰度', type: 'peaking', frequency: 3800, gain: 3.5, q: 1.2 },
          { id: 'air', label: '空气感', type: 'highshelf', frequency: 10000, gain: 2.0, q: 0.7 },
        ],
      },
      compressor: { enabled: true, thresholdDb: -22, ratio: 4.5, attackMs: 5, releaseMs: 90, kneeDb: 6, makeupGainDb: 4.5 },
      normalize: { enabled: true, mode: 'lufs', targetPeakDb: -1.0, targetLufs: -14.0, limiterCeilingDb: -0.3 },
    },
  },
  {
    id: 'heavy-denoise',
    name: '强力降噪',
    subtitle: '嘈杂环境救场 · 深度降噪门',
    params: {
      ...createDefaultParams(),
      denoise: { enabled: true, reductionDb: 22, sensitivity: 1.6, autoFloor: true },
      noiseGate: { enabled: true, thresholdDb: -38, attackMs: 6, releaseMs: 110, rangeDb: -48 },
      highPass: { enabled: true, frequency: 120 },
      deEsser: { enabled: true, frequency: 6800, thresholdDb: -26, reductionDb: 6 },
      compressor: { enabled: true, thresholdDb: -18, ratio: 3.0, attackMs: 8, releaseMs: 120, kneeDb: 8, makeupGainDb: 2.0 },
    },
  },
];

/**
 * Full offline AU-style DSP rendering pipeline.
 * Produces a high-precision processed AudioBuffer ready for playback, waveform diff, and WAV export.
 */
export async function renderAuProcessedBuffer(
  source: AudioBuffer,
  params: AuEffectParams,
  capturedNoiseProfile: SpectralNoiseProfile | null
): Promise<AudioBuffer> {
  const sr = source.sampleRate;
  const numChannels = source.numberOfChannels;
  const length = source.length;

  // If bypassed, return an exact clone
  if (params.bypassAll) {
    const offline = new OfflineAudioContext(numChannels, length, sr);
    const out = offline.createBuffer(numChannels, length, sr);
    for (let c = 0; c < numChannels; c++) {
      out.getChannelData(c).set(source.getChannelData(c));
    }
    return out;
  }

  // Stage 1: Sample-level DSP (Spectral Denoise -> Noise Gate -> De-Esser)
  const stage1 = new OfflineAudioContext(numChannels, length, sr).createBuffer(numChannels, length, sr);

  const activeProfile =
    params.denoise.enabled
      ? capturedNoiseProfile || (params.denoise.autoFloor ? estimateAutoNoiseProfile(source) : null)
      : null;

  for (let c = 0; c < numChannels; c++) {
    let data: Float32Array = new Float32Array(source.getChannelData(c));

    if (params.denoise.enabled && activeProfile && params.denoise.reductionDb > 0) {
      data = applySpectralDenoise(
        data,
        activeProfile,
        params.denoise.reductionDb,
        params.denoise.sensitivity
      );
    }

    if (params.noiseGate.enabled) {
      data = applyNoiseGate(
        data,
        sr,
        params.noiseGate.thresholdDb,
        params.noiseGate.attackMs,
        params.noiseGate.releaseMs,
        params.noiseGate.rangeDb
      );
    }

    if (params.deEsser.enabled && params.deEsser.reductionDb > 0) {
      data = applyDeEsser(
        data,
        sr,
        params.deEsser.frequency,
        params.deEsser.thresholdDb,
        params.deEsser.reductionDb
      );
    }

    stage1.copyToChannel(data as Float32Array<ArrayBuffer>, c);
  }

  // Stage 2: Web Audio Graph Offline Rendering (HPF -> 5-Band EQ -> Dynamics Compressor -> Makeup Gain)
  const offlineCtx = new OfflineAudioContext(numChannels, length, sr);
  const srcNode = offlineCtx.createBufferSource();
  srcNode.buffer = stage1;

  let lastNode: AudioNode = srcNode;

  if (params.highPass.enabled) {
    const hpf = offlineCtx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = params.highPass.frequency;
    hpf.Q.value = 0.707;
    lastNode.connect(hpf);
    lastNode = hpf;
  }

  if (params.eq.enabled) {
    for (const band of params.eq.bands) {
      if (Math.abs(band.gain) < 0.05) continue;
      const filter = offlineCtx.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      filter.gain.value = band.gain;
      filter.Q.value = band.q;
      lastNode.connect(filter);
      lastNode = filter;
    }
  }

  if (params.compressor.enabled) {
    const comp = offlineCtx.createDynamicsCompressor();
    comp.threshold.value = params.compressor.thresholdDb;
    comp.ratio.value = params.compressor.ratio;
    comp.attack.value = params.compressor.attackMs / 1000;
    comp.release.value = params.compressor.releaseMs / 1000;
    comp.knee.value = params.compressor.kneeDb;
    lastNode.connect(comp);
    lastNode = comp;

    if (Math.abs(params.compressor.makeupGainDb) >= 0.05) {
      const makeup = offlineCtx.createGain();
      makeup.gain.value = dbToLinear(params.compressor.makeupGainDb);
      lastNode.connect(makeup);
      lastNode = makeup;
    }
  }

  // Vocal Reverb (Parallel Dry/Wet with Pre-Delay + Convolver + High-Cut Damping)
  if (params.reverb.enabled && params.reverb.mix > 0.005) {
    const dryGain = offlineCtx.createGain();
    const wetGain = offlineCtx.createGain();
    const sumNode = offlineCtx.createGain();

    const mix = Math.max(0, Math.min(0.7, params.reverb.mix));
    dryGain.gain.value = Math.cos(mix * Math.PI * 0.5);
    wetGain.gain.value = Math.sin(mix * Math.PI * 0.5);

    const preDelay = offlineCtx.createDelay(0.2);
    preDelay.delayTime.value = Math.max(0, params.reverb.preDelayMs) / 1000;

    const convolver = offlineCtx.createConvolver();
    convolver.buffer = createReverbImpulseResponse(
      offlineCtx,
      params.reverb.decaySec,
      params.reverb.roomType
    );

    // High-cut damping keeps reverb tail warm and prevents sibilance splash
    const dampFilter = offlineCtx.createBiquadFilter();
    dampFilter.type = 'lowpass';
    dampFilter.frequency.value = params.reverb.dampingHz;
    dampFilter.Q.value = 0.707;

    // Gentle low-cut on wet path prevents muddy low-end buildup
    const wetHpf = offlineCtx.createBiquadFilter();
    wetHpf.type = 'highpass';
    wetHpf.frequency.value = 180;

    lastNode.connect(dryGain);
    dryGain.connect(sumNode);

    lastNode.connect(preDelay);
    preDelay.connect(wetHpf);
    wetHpf.connect(convolver);
    convolver.connect(dampFilter);
    dampFilter.connect(wetGain);
    wetGain.connect(sumNode);

    lastNode = sumNode;
  }

  lastNode.connect(offlineCtx.destination);
  srcNode.start(0);

  const stage2 = await offlineCtx.startRendering();

  // Stage 3: Loudness Normalization (LUFS or Peak) + True-Peak Soft/Hard Limiter
  if (params.normalize.enabled) {
    const metrics = analyzeAudioBuffer(stage2);
    let gainDb = 0;

    if (params.normalize.mode === 'lufs') {
      if (metrics.lufs > -70) {
        gainDb = params.normalize.targetLufs - metrics.lufs;
        // Clamp extreme gain boosts on near-silent tracks
        gainDb = Math.max(-24, Math.min(24, gainDb));
      }
    } else {
      if (metrics.peakDb > -80) {
        gainDb = params.normalize.targetPeakDb - metrics.peakDb;
        gainDb = Math.max(-24, Math.min(24, gainDb));
      }
    }

    const linearGain = dbToLinear(gainDb);
    const ceiling = dbToLinear(params.normalize.limiterCeilingDb);

    for (let c = 0; c < stage2.numberOfChannels; c++) {
      const ch = stage2.getChannelData(c);
      for (let i = 0; i < ch.length; i++) {
        let v = ch[i] * linearGain;
        // Smooth soft-knee brickwall limiter near ceiling
        const absV = Math.abs(v);
        if (absV > ceiling * 0.92) {
          const sign = v < 0 ? -1 : 1;
          const kneeStart = ceiling * 0.92;
          const excess = absV - kneeStart;
          const headroom = ceiling - kneeStart;
          const compressed = kneeStart + headroom * Math.tanh(excess / Math.max(1e-5, headroom));
          v = sign * Math.min(ceiling, compressed);
        }
        ch[i] = v;
      }
    }
  }

  return stage2;
}

/**
 * Compute combined EQ + High-Pass magnitude response (in dB) across frequencies for the visual EQ curve.
 */
export function computeEqFrequencyResponse(
  params: AuEffectParams,
  frequencies: Float32Array,
  sampleRate = 48000
): Float32Array {
  const totalDb = new Float32Array(frequencies.length);
  if (params.bypassAll) return totalDb;

  const ctx = new OfflineAudioContext(1, 1, sampleRate);
  const mag = new Float32Array(frequencies.length);
  const phase = new Float32Array(frequencies.length);

  if (params.highPass.enabled) {
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.value = params.highPass.frequency;
    hpf.Q.value = 0.707;
    hpf.getFrequencyResponse(frequencies as Float32Array<ArrayBuffer>, mag, phase);
    for (let i = 0; i < frequencies.length; i++) {
      totalDb[i] += 20 * Math.log10(Math.max(1e-5, mag[i]));
    }
  }

  if (params.eq.enabled) {
    for (const band of params.eq.bands) {
      if (Math.abs(band.gain) < 0.01) continue;
      const f = ctx.createBiquadFilter();
      f.type = band.type;
      f.frequency.value = band.frequency;
      f.gain.value = band.gain;
      f.Q.value = band.q;
      f.getFrequencyResponse(frequencies as Float32Array<ArrayBuffer>, mag, phase);
      for (let i = 0; i < frequencies.length; i++) {
        totalDb[i] += 20 * Math.log10(Math.max(1e-5, mag[i]));
      }
    }
  }

  return totalDb;
}
