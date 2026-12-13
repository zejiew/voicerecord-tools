import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Gauge,
  Power,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Volume2,
} from 'lucide-react';
import type { AuEffectParams, SelectionRange, SpectralNoiseProfile } from '../types/audio';
import { AU_PRESETS, computeEqFrequencyResponse } from '../audio/auProcessor';

interface AuEffectsRackProps {
  params: AuEffectParams;
  activePresetId: string;
  noiseProfile: SpectralNoiseProfile | null;
  selection: SelectionRange | null;
  isProcessing: boolean;
  hasAudio: boolean;
  onChangeParams: (next: AuEffectParams) => void;
  onSelectPreset: (presetId: string) => void;
  onCaptureNoisePrint: () => void;
  onClearNoisePrint: () => void;
  onApplyProcess: () => void;
}

type RackTab = 'eq' | 'denoise' | 'dynamics' | 'reverb' | 'loudness';

export const AuEffectsRack: React.FC<AuEffectsRackProps> = ({
  params,
  activePresetId,
  noiseProfile,
  selection,
  isProcessing,
  hasAudio,
  onChangeParams,
  onSelectPreset,
  onCaptureNoisePrint,
  onClearNoisePrint,
  onApplyProcess,
}) => {
  const [activeTab, setActiveTab] = useState<RackTab>('eq');
  const eqCanvasRef = useRef<HTMLCanvasElement>(null);

  // Draw live EQ + High-Pass frequency response curve
  useEffect(() => {
    if (activeTab !== 'eq') return;
    const canvas = eqCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, w, h);

    const minF = 20;
    const maxF = 20000;
    const logMin = Math.log10(minF);
    const logMax = Math.log10(maxF);

    const freqTicks = [50, 100, 250, 500, 1000, 2000, 4000, 8000, 16000];
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';

    for (const f of freqTicks) {
      const x = ((Math.log10(f) - logMin) / (logMax - logMin)) * w;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 2, h - 4);
    }

    // Horizontal dB lines (-12, -6, 0, +6, +12)
    const dbRange = 18;
    const dbToY = (db: number) => h / 2 - (db / dbRange) * (h / 2 - 10);
    for (const db of [-12, -6, 0, 6, 12]) {
      const y = dbToY(db);
      ctx.strokeStyle = db === 0 ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.08)';
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Compute response
    const numPoints = 180;
    const freqs = new Float32Array(numPoints);
    for (let i = 0; i < numPoints; i++) {
      freqs[i] = Math.pow(10, logMin + (i / (numPoints - 1)) * (logMax - logMin));
    }
    const respDb = computeEqFrequencyResponse(params, freqs);

    // Fill area under curve
    ctx.beginPath();
    ctx.moveTo(0, dbToY(0));
    for (let i = 0; i < numPoints; i++) {
      const x = (i / (numPoints - 1)) * w;
      const y = dbToY(Math.max(-dbRange, Math.min(dbRange, respDb[i])));
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, dbToY(0));
    ctx.closePath();
    ctx.fillStyle = params.bypassAll ? 'rgba(148, 163, 184, 0.08)' : 'rgba(0, 229, 255, 0.14)';
    ctx.fill();

    // Stroke curve
    ctx.beginPath();
    for (let i = 0; i < numPoints; i++) {
      const x = (i / (numPoints - 1)) * w;
      const y = dbToY(Math.max(-dbRange, Math.min(dbRange, respDb[i])));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = params.bypassAll ? '#64748b' : '#00e5ff';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Plot band nodes
    if (!params.bypassAll && params.eq.enabled) {
      for (const band of params.eq.bands) {
        const x = ((Math.log10(band.frequency) - logMin) / (logMax - logMin)) * w;
        const y = dbToY(band.gain);
        ctx.fillStyle = '#0c0f15';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }, [params, activeTab]);

  const updateBandGain = (id: string, gain: number) => {
    onChangeParams({
      ...params,
      bypassAll: false,
      eq: {
        ...params.eq,
        bands: params.eq.bands.map((b) => (b.id === id ? { ...b, gain } : b)),
      },
    });
  };

  return (
    <div className="au-rack-panel">
      {/* Header + Global Bypass + Render CTA */}
      <div className="au-rack-header">
        <div className="au-rack-title">
          <Sparkles size={16} className="accent-cyan" />
          <span>AU 声音优化机架 (Effects Rack)</span>
        </div>
        <div className="au-rack-actions">
          <button
            className={`btn-pill ${params.bypassAll ? 'btn-warning' : 'btn-subtle'}`}
            onClick={() => onChangeParams({ ...params, bypassAll: !params.bypassAll })}
            title="全部效果直通对比"
          >
            <Power size={13} />
            {params.bypassAll ? '已直通 (Bypass)' : '效果已开启'}
          </button>
          <button
            className="btn-primary-sm"
            disabled={!hasAudio || isProcessing}
            onClick={onApplyProcess}
          >
            <AudioWaveform size={14} />
            {isProcessing ? 'DSP 渲染中...' : '应用并渲染优化'}
          </button>
        </div>
      </div>

      {/* Presets Strip */}
      <div className="preset-strip">
        {AU_PRESETS.map((preset) => (
          <button
            key={preset.id}
            className={`preset-chip ${activePresetId === preset.id ? 'active' : ''}`}
            onClick={() => onSelectPreset(preset.id)}
          >
            <span className="preset-name">{preset.name}</span>
            <span className="preset-sub">{preset.subtitle}</span>
          </button>
        ))}
      </div>

      {/* Effect Module Tabs */}
      <div className="rack-tabs">
        <button
          className={`rack-tab ${activeTab === 'eq' ? 'active' : ''}`}
          onClick={() => setActiveTab('eq')}
        >
          <Sliders size={14} />
          <span>低切 & 5段均衡 (EQ)</span>
          <span className={`dot ${params.eq.enabled || params.highPass.enabled ? 'on' : ''}`} />
        </button>
        <button
          className={`rack-tab ${activeTab === 'denoise' ? 'active' : ''}`}
          onClick={() => setActiveTab('denoise')}
        >
          <ShieldCheck size={14} />
          <span>降噪 & 噪声门</span>
          <span className={`dot ${params.denoise.enabled || params.noiseGate.enabled ? 'on' : ''}`} />
        </button>
        <button
          className={`rack-tab ${activeTab === 'dynamics' ? 'active' : ''}`}
          onClick={() => setActiveTab('dynamics')}
        >
          <Activity size={14} />
          <span>压缩器 & 齿音消除</span>
          <span className={`dot ${params.compressor.enabled || params.deEsser.enabled ? 'on' : ''}`} />
        </button>
        <button
          className={`rack-tab ${activeTab === 'reverb' ? 'active' : ''}`}
          onClick={() => setActiveTab('reverb')}
        >
          <Radio size={14} />
          <span>人声混响 (Reverb)</span>
          <span className={`dot ${params.reverb.enabled ? 'on' : ''}`} />
        </button>
        <button
          className={`rack-tab ${activeTab === 'loudness' ? 'active' : ''}`}
          onClick={() => setActiveTab('loudness')}
        >
          <Gauge size={14} />
          <span>响度标准化 & 限制器</span>
          <span className={`dot ${params.normalize.enabled ? 'on' : ''}`} />
        </button>
      </div>

      {/* Tab Body */}
      <div className="rack-body">
        {activeTab === 'eq' && (
          <div className="rack-section">
            <canvas ref={eqCanvasRef} className="eq-curve-canvas" />
            <div className="module-row-header">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={params.highPass.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      highPass: { ...params.highPass, enabled: e.target.checked },
                    })
                  }
                />
                <span>高通低切滤波 (Low-Cut 去除喷麦/空调低频嗡嗡声)</span>
              </label>
              <span className="val-badge">{params.highPass.frequency} Hz</span>
            </div>
            <input
              type="range"
              min={40}
              max={220}
              step={5}
              value={params.highPass.frequency}
              disabled={!params.highPass.enabled}
              onChange={(e) =>
                onChangeParams({
                  ...params,
                  bypassAll: false,
                  highPass: { ...params.highPass, frequency: Number(e.target.value) },
                })
              }
            />

            <div className="module-row-header" style={{ marginTop: 12 }}>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={params.eq.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      eq: { ...params.eq, enabled: e.target.checked },
                    })
                  }
                />
                <span>5段参数均衡器 (Parametric EQ)</span>
              </label>
              <button
                className="btn-link"
                onClick={() =>
                  onChangeParams({
                    ...params,
                    eq: {
                      ...params.eq,
                      bands: params.eq.bands.map((b) => ({ ...b, gain: 0 })),
                    },
                  })
                }
              >
                <RotateCcw size={12} /> 归零
              </button>
            </div>

            <div className="eq-bands-grid">
              {params.eq.bands.map((band) => (
                <div key={band.id} className="eq-band-card">
                  <div className="eq-band-top">
                    <span className="eq-band-name">{band.label}</span>
                    <span className="eq-band-freq">
                      {band.frequency >= 1000
                        ? `${(band.frequency / 1000).toFixed(1)}kHz`
                        : `${band.frequency}Hz`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={band.gain}
                    disabled={!params.eq.enabled}
                    onChange={(e) => updateBandGain(band.id, Number(e.target.value))}
                  />
                  <span className={`eq-band-gain ${band.gain > 0 ? 'pos' : band.gain < 0 ? 'neg' : ''}`}>
                    {band.gain > 0 ? `+${band.gain.toFixed(1)}` : band.gain.toFixed(1)} dB
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'denoise' && (
          <div className="rack-two-col">
            <div className="rack-card">
              <div className="module-row-header">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.denoise.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        denoise: { ...params.denoise, enabled: e.target.checked },
                      })
                    }
                  />
                  <span>频谱降噪 (AU 捕捉噪声打印)</span>
                </label>
              </div>
              <div className="noise-print-box">
                <div className="noise-print-status">
                  {noiseProfile
                    ? `已捕捉样本：${noiseProfile.sourceLabel}`
                    : '未手动捕捉（将自动分析最安静片段作为底噪）'}
                </div>
                <div className="noise-print-btns">
                  <button
                    className="btn-subtle-sm"
                    disabled={!hasAudio || !selection}
                    onClick={onCaptureNoisePrint}
                    title="在波形图上拖选一段纯底噪区域，然后点击捕捉"
                  >
                    捕捉选区噪声样本
                  </button>
                  {noiseProfile && (
                    <button className="btn-link" onClick={onClearNoisePrint}>
                      清除
                    </button>
                  )}
                </div>
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>降噪幅度 (Reduction)</span>
                  <span>{params.denoise.reductionDb} dB</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={30}
                  step={1}
                  value={params.denoise.reductionDb}
                  disabled={!params.denoise.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      denoise: { ...params.denoise, reductionDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>灵敏度 (Sensitivity)</span>
                  <span>{params.denoise.sensitivity.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.05}
                  value={params.denoise.sensitivity}
                  disabled={!params.denoise.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      denoise: { ...params.denoise, sensitivity: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>

            <div className="rack-card">
              <div className="module-row-header">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.noiseGate.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        noiseGate: { ...params.noiseGate, enabled: e.target.checked },
                      })
                    }
                  />
                  <span>智能噪声门 (Noise Gate)</span>
                </label>
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>开启阈值 (Threshold)</span>
                  <span>{params.noiseGate.thresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-75}
                  max={-15}
                  step={1}
                  value={params.noiseGate.thresholdDb}
                  disabled={!params.noiseGate.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      noiseGate: { ...params.noiseGate, thresholdDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>静音衰减深度 (Range)</span>
                  <span>{params.noiseGate.rangeDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={-6}
                  step={2}
                  value={params.noiseGate.rangeDb}
                  disabled={!params.noiseGate.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      noiseGate: { ...params.noiseGate, rangeDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>释放时间 (Release)</span>
                  <span>{params.noiseGate.releaseMs} ms</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={400}
                  step={10}
                  value={params.noiseGate.releaseMs}
                  disabled={!params.noiseGate.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      noiseGate: { ...params.noiseGate, releaseMs: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'dynamics' && (
          <div className="rack-two-col">
            <div className="rack-card">
              <div className="module-row-header">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.compressor.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        compressor: { ...params.compressor, enabled: e.target.checked },
                      })
                    }
                  />
                  <span>动态压缩器 (Dynamics Compressor)</span>
                </label>
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>阈值 (Threshold)</span>
                  <span>{params.compressor.thresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-45}
                  max={0}
                  step={1}
                  value={params.compressor.thresholdDb}
                  disabled={!params.compressor.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      compressor: { ...params.compressor, thresholdDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>压缩比 (Ratio)</span>
                  <span>{params.compressor.ratio.toFixed(1)} : 1</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.5}
                  value={params.compressor.ratio}
                  disabled={!params.compressor.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      compressor: { ...params.compressor, ratio: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>启动 / 释放 (Attack / Release)</span>
                  <span>
                    {params.compressor.attackMs}ms / {params.compressor.releaseMs}ms
                  </span>
                </div>
                <div className="dual-sliders">
                  <input
                    type="range"
                    min={1}
                    max={60}
                    step={1}
                    value={params.compressor.attackMs}
                    disabled={!params.compressor.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        compressor: { ...params.compressor, attackMs: Number(e.target.value) },
                      })
                    }
                  />
                  <input
                    type="range"
                    min={30}
                    max={500}
                    step={10}
                    value={params.compressor.releaseMs}
                    disabled={!params.compressor.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        compressor: { ...params.compressor, releaseMs: Number(e.target.value) },
                      })
                    }
                  />
                </div>
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>增益补偿 (Makeup Gain)</span>
                  <span>+{params.compressor.makeupGainDb.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={15}
                  step={0.5}
                  value={params.compressor.makeupGainDb}
                  disabled={!params.compressor.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      compressor: { ...params.compressor, makeupGainDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>

            <div className="rack-card">
              <div className="module-row-header">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.deEsser.enabled}
                    onChange={(e) =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        deEsser: { ...params.deEsser, enabled: e.target.checked },
                      })
                    }
                  />
                  <span>齿音消除 (AU De-Esser)</span>
                </label>
              </div>
              <p className="module-hint">
                精准压制人声中刺耳的 "s / sh / x / q" 高频齿音，同时保留语音通透度。
              </p>
              <div className="slider-row">
                <div className="slider-head">
                  <span>中心频点 (Center Freq)</span>
                  <span>{(params.deEsser.frequency / 1000).toFixed(1)} kHz</span>
                </div>
                <input
                  type="range"
                  min={4500}
                  max={9500}
                  step={100}
                  value={params.deEsser.frequency}
                  disabled={!params.deEsser.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      deEsser: { ...params.deEsser, frequency: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>触发阈值 (Threshold)</span>
                  <span>{params.deEsser.thresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-42}
                  max={-10}
                  step={1}
                  value={params.deEsser.thresholdDb}
                  disabled={!params.deEsser.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      deEsser: { ...params.deEsser, thresholdDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="slider-row">
                <div className="slider-head">
                  <span>最大压制量 (Max Reduction)</span>
                  <span>-{params.deEsser.reductionDb} dB</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={params.deEsser.reductionDb}
                  disabled={!params.deEsser.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      deEsser: { ...params.deEsser, reductionDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'reverb' && (
          <div className="rack-card">
            <div className="module-row-header">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={params.reverb.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      reverb: { ...params.reverb, enabled: e.target.checked },
                    })
                  }
                />
                <span>人声卷积混响 (AU Studio Reverb · 增添空间包裹感与润色)</span>
              </label>
              <div className="segmented-control">
                {(
                  [
                    { id: 'vocal-booth', label: '人声棚', decay: 0.45, pre: 10 },
                    { id: 'studio', label: '演播室', decay: 0.85, pre: 18 },
                    { id: 'hall', label: '温暖大厅', decay: 1.65, pre: 28 },
                    { id: 'cinema', label: '剧场影院', decay: 2.4, pre: 38 },
                  ] as const
                ).map((room) => (
                  <button
                    key={room.id}
                    className={params.reverb.roomType === room.id ? 'active' : ''}
                    onClick={() =>
                      onChangeParams({
                        ...params,
                        bypassAll: false,
                        reverb: {
                          ...params.reverb,
                          enabled: true,
                          roomType: room.id,
                          decaySec: room.decay,
                          preDelayMs: room.pre,
                        },
                      })
                    }
                  >
                    {room.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rack-two-col">
              <div className="slider-row">
                <div className="slider-head">
                  <span>干湿比 (Wet Mix · 配音建议 8%~20%)</span>
                  <span className="accent-cyan">{Math.round(params.reverb.mix * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.01}
                  value={params.reverb.mix}
                  disabled={!params.reverb.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      reverb: { ...params.reverb, mix: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>混响尾音时长 (Decay Time)</span>
                  <span>{params.reverb.decaySec.toFixed(2)} s</span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={3.8}
                  step={0.05}
                  value={params.reverb.decaySec}
                  disabled={!params.reverb.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      reverb: { ...params.reverb, decaySec: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>预延迟 (Pre-Delay · 保留吐字清晰度)</span>
                  <span>{params.reverb.preDelayMs} ms</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  step={2}
                  value={params.reverb.preDelayMs}
                  disabled={!params.reverb.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      reverb: { ...params.reverb, preDelayMs: Number(e.target.value) },
                    })
                  }
                />
              </div>

              <div className="slider-row">
                <div className="slider-head">
                  <span>高频阻尼 (Damping · 柔和尾音防刺耳)</span>
                  <span>{(params.reverb.dampingHz / 1000).toFixed(1)} kHz</span>
                </div>
                <input
                  type="range"
                  min={1800}
                  max={12000}
                  step={200}
                  value={params.reverb.dampingHz}
                  disabled={!params.reverb.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      reverb: { ...params.reverb, dampingHz: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'loudness' && (
          <div className="rack-card">
            <div className="module-row-header">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={params.normalize.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      normalize: { ...params.normalize, enabled: e.target.checked },
                    })
                  }
                />
                <span>响度标准化 & 防爆音硬限制器 (Normalize & Hard Limiter)</span>
              </label>
              <div className="segmented-control">
                <button
                  className={params.normalize.mode === 'lufs' ? 'active' : ''}
                  onClick={() =>
                    onChangeParams({
                      ...params,
                      normalize: { ...params.normalize, mode: 'lufs' },
                    })
                  }
                >
                  响度匹配 (LUFS)
                </button>
                <button
                  className={params.normalize.mode === 'peak' ? 'active' : ''}
                  onClick={() =>
                    onChangeParams({
                      ...params,
                      normalize: { ...params.normalize, mode: 'peak' },
                    })
                  }
                >
                  峰值标准化 (dBFS)
                </button>
              </div>
            </div>

            {params.normalize.mode === 'lufs' ? (
              <div className="slider-row">
                <div className="slider-head">
                  <span>
                    <Volume2 size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                    目标集成响度 (广播 -16 / 短视频 -14 / 影视 -23 LUFS)
                  </span>
                  <span className="accent-cyan">{params.normalize.targetLufs.toFixed(1)} LUFS</span>
                </div>
                <input
                  type="range"
                  min={-24}
                  max={-10}
                  step={0.5}
                  value={params.normalize.targetLufs}
                  disabled={!params.normalize.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      normalize: { ...params.normalize, targetLufs: Number(e.target.value) },
                    })
                  }
                />
              </div>
            ) : (
              <div className="slider-row">
                <div className="slider-head">
                  <span>目标峰值电平 (Target Peak)</span>
                  <span className="accent-cyan">{params.normalize.targetPeakDb.toFixed(1)} dBFS</span>
                </div>
                <input
                  type="range"
                  min={-6}
                  max={-0.1}
                  step={0.1}
                  value={params.normalize.targetPeakDb}
                  disabled={!params.normalize.enabled}
                  onChange={(e) =>
                    onChangeParams({
                      ...params,
                      bypassAll: false,
                      normalize: { ...params.normalize, targetPeakDb: Number(e.target.value) },
                    })
                  }
                />
              </div>
            )}

            <div className="slider-row">
              <div className="slider-head">
                <span>硬限制器天花板 (True-Peak Limiter Ceiling · 防止爆音削波)</span>
                <span>{params.normalize.limiterCeilingDb.toFixed(1)} dBFS</span>
              </div>
              <input
                type="range"
                min={-3.0}
                max={-0.1}
                step={0.1}
                value={params.normalize.limiterCeilingDb}
                disabled={!params.normalize.enabled}
                onChange={(e) =>
                  onChangeParams({
                    ...params,
                    bypassAll: false,
                    normalize: { ...params.normalize, limiterCeilingDb: Number(e.target.value) },
                  })
                }
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
