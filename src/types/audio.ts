export interface EqBand {
  id: string;
  label: string;
  type: BiquadFilterType;
  frequency: number; // Hz
  gain: number;      // dB (-18 to +18)
  q: number;         // Q factor
}

export interface AuEffectParams {
  bypassAll: boolean;

  // 1. Spectral Noise Reduction (AU 捕捉噪声打印 & 降噪)
  denoise: {
    enabled: boolean;
    reductionDb: number;    // 0 to 30 dB
    sensitivity: number;    // 0.5 to 3.0
    autoFloor: boolean;     // auto-estimate noise floor if no noise print captured
  };

  // 2. Noise Gate (噪声门)
  noiseGate: {
    enabled: boolean;
    thresholdDb: number;    // -80 to -10 dB
    attackMs: number;       // 1 to 50 ms
    releaseMs: number;      // 20 to 500 ms
    rangeDb: number;        // attenuation depth, e.g. -40 dB
  };

  // 3. High-Pass / Low-Cut Filter (低切去喷麦/底噪嗡嗡声)
  highPass: {
    enabled: boolean;
    frequency: number;      // 40 to 250 Hz
  };

  // 4. 5-Band Parametric EQ (参数均衡器)
  eq: {
    enabled: boolean;
    bands: EqBand[];
  };

  // 5. De-Esser (齿音消除)
  deEsser: {
    enabled: boolean;
    frequency: number;      // 4500 to 9500 Hz
    thresholdDb: number;    // -45 to -5 dB
    reductionDb: number;    // 0 to 18 dB
  };

  // 6. Dynamics Compressor (动态压缩器)
  compressor: {
    enabled: boolean;
    thresholdDb: number;    // -50 to 0 dB
    ratio: number;          // 1 to 20
    attackMs: number;       // 1 to 100 ms
    releaseMs: number;      // 20 to 1000 ms
    kneeDb: number;         // 0 to 40 dB
    makeupGainDb: number;   // -6 to +24 dB
  };

  // 7. Vocal Reverb (人声混响 - 卷积脉冲混响)
  reverb: {
    enabled: boolean;
    roomType: 'studio' | 'vocal-booth' | 'hall' | 'cinema';
    mix: number;            // 0 to 0.6 (Wet ratio)
    decaySec: number;       // 0.2 to 4.0 s
    preDelayMs: number;     // 0 to 80 ms
    dampingHz: number;      // 1500 to 12000 Hz (warmth high-cut)
  };

  // 8. Loudness Normalize & Hard Limiter (响度标准化 & 硬限制器)
  normalize: {
    enabled: boolean;
    mode: 'peak' | 'lufs';
    targetPeakDb: number;   // -6 to -0.1 dBFS
    targetLufs: number;     // -24 to -10 LUFS
    limiterCeilingDb: number; // -3 to -0.1 dBFS
  };
}

export interface AudioMetrics {
  peakDb: number;
  rmsDb: number;
  lufs: number;
  noiseFloorDb: number;
  snrDb: number;
  clippingSamples: number;
  duration: number;
  sampleRate: number;
  channels: number;
}

export interface SelectionRange {
  start: number; // seconds
  end: number;   // seconds
}

export interface SpectralNoiseProfile {
  magnitudes: Float32Array;
  fftSize: number;
  sampleRate: number;
  sourceLabel: string;
}

export interface TakeItem {
  id: string;
  name: string;
  createdAt: number;
  rawBuffer: AudioBuffer;
  processedBuffer: AudioBuffer | null;
  rawMetrics: AudioMetrics;
  processedMetrics: AudioMetrics | null;
  starred: boolean;
  notes?: string;
}

export interface PresetDefinition {
  id: string;
  name: string;
  subtitle: string;
  params: AuEffectParams;
}
