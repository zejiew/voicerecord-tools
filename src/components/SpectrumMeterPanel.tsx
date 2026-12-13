import React, { useEffect, useRef, useState } from 'react';
import type { AudioMetrics } from '../types/audio';
import { linearToDb, MIN_DB } from '../audio/dspUtils';

interface SpectrumMeterPanelProps {
  analyser: AnalyserNode | null;
  isActive: boolean;
  rawMetrics: AudioMetrics | null;
  processedMetrics: AudioMetrics | null;
  showProcessed: boolean;
}

export const SpectrumMeterPanel: React.FC<SpectrumMeterPanelProps> = ({
  analyser,
  isActive,
  rawMetrics,
  processedMetrics,
  showProcessed,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [livePeakDb, setLivePeakDb] = useState<number>(MIN_DB);
  const [liveRmsDb, setLiveRmsDb] = useState<number>(MIN_DB);
  const [peakHoldDb, setPeakHoldDb] = useState<number>(MIN_DB);
  const peakHoldRef = useRef<number>(MIN_DB);
  const peakHoldDecayRef = useRef<number>(0);

  useEffect(() => {
    let rafId = 0;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 1024);
    const timeData = new Float32Array(analyser ? analyser.fftSize : 2048);
    const peakCurve = new Float32Array(128);

    const draw = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = window.devicePixelRatio || 1;
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(200, Math.floor(rect.width));
          const h = Math.max(90, Math.floor(rect.height));
          if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
            canvas.width = w * dpr;
            canvas.height = h * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          ctx.fillStyle = '#0c0f15';
          ctx.fillRect(0, 0, w, h);

          // Frequency grid lines (log scale 30Hz - 20kHz)
          const minF = 30;
          const maxF = 20000;
          const logMin = Math.log10(minF);
          const logMax = Math.log10(maxF);
          const labels = [60, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

          ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
          ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';

          for (const f of labels) {
            const x = ((Math.log10(f) - logMin) / (logMax - logMin)) * w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h - 14);
            ctx.stroke();
            const txt = f >= 1000 ? `${f / 1000}k` : `${f}`;
            ctx.fillText(txt, x + 2, h - 4);
          }

          if (analyser && isActive) {
            analyser.getByteFrequencyData(freqData);
            analyser.getFloatTimeDomainData(timeData);

            // Compute live peak & RMS
            let peak = 0;
            let sumSq = 0;
            for (let i = 0; i < timeData.length; i++) {
              const a = Math.abs(timeData[i]);
              if (a > peak) peak = a;
              sumSq += timeData[i] * timeData[i];
            }
            const pDb = linearToDb(peak);
            const rDb = linearToDb(Math.sqrt(sumSq / timeData.length));
            setLivePeakDb(pDb);
            setLiveRmsDb(rDb);

            if (pDb > peakHoldRef.current) {
              peakHoldRef.current = pDb;
              peakHoldDecayRef.current = 45;
            } else if (peakHoldDecayRef.current > 0) {
              peakHoldDecayRef.current--;
            } else {
              peakHoldRef.current = Math.max(MIN_DB, peakHoldRef.current - 0.6);
            }
            setPeakHoldDb(peakHoldRef.current);

            const sr = analyser.context.sampleRate || 48000;
            const binCount = freqData.length;
            const bars = 96;
            const plotH = h - 16;

            // Gradient fill for spectrum
            const grad = ctx.createLinearGradient(0, 0, 0, plotH);
            grad.addColorStop(0, '#ff3d71');
            grad.addColorStop(0.35, '#fbbf24');
            grad.addColorStop(0.65, '#00e5ff');
            grad.addColorStop(1, '#0ea5e9');
            ctx.fillStyle = grad;

            const barW = Math.max(1.5, w / bars - 1);
            for (let b = 0; b < bars; b++) {
              const f0 = Math.pow(10, logMin + (b / bars) * (logMax - logMin));
              const f1 = Math.pow(10, logMin + ((b + 1) / bars) * (logMax - logMin));
              const idx0 = Math.max(0, Math.floor((f0 / (sr / 2)) * binCount));
              const idx1 = Math.min(binCount - 1, Math.max(idx0, Math.floor((f1 / (sr / 2)) * binCount)));

              let maxVal = 0;
              for (let k = idx0; k <= idx1; k++) {
                if (freqData[k] > maxVal) maxVal = freqData[k];
              }
              const norm = maxVal / 255;
              peakCurve[b] = Math.max(norm, peakCurve[b] * 0.96);

              const barH = norm * plotH;
              const x = (b / bars) * w;
              ctx.fillRect(x, plotH - barH, barW, barH);

              // Peak cap
              ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
              ctx.fillRect(x, plotH - peakCurve[b] * plotH - 1, barW, 1.5);
              ctx.fillStyle = grad;
            }
          } else {
            ctx.fillStyle = 'rgba(148, 163, 184, 0.38)';
            ctx.font = '11px system-ui, sans-serif';
            ctx.fillText('实时频谱分析仪 (20Hz - 20kHz FFT) · 录音或播放时激活', 12, 22);
            setLivePeakDb(MIN_DB);
            setLiveRmsDb(MIN_DB);
          }
        }
      }

      if (isActive) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => cancelAnimationFrame(rafId);
  }, [analyser, isActive]);

  const metrics = showProcessed && processedMetrics ? processedMetrics : rawMetrics;

  const dbToPercent = (db: number) => {
    const clamped = Math.max(-60, Math.min(0, db));
    return ((clamped + 60) / 60) * 100;
  };

  const fmtDb = (v: number | undefined) =>
    v === undefined || v <= -90 ? '-∞ dB' : `${v.toFixed(1)} dB`;

  return (
    <div className="telemetry-grid">
      {/* Real-time FFT Spectrum */}
      <div className="spectrum-card">
        <div className="card-mini-header">
          <span>实时频谱分析仪 (FFT Spectrum)</span>
          <span className="badge-subtle">
            {isActive ? 'LIVE 60FPS' : 'STANDBY'}
          </span>
        </div>
        <canvas ref={canvasRef} className="spectrum-canvas" />
      </div>

      {/* Live Level Meter + Audio Parameters */}
      <div className="metrics-card">
        <div className="card-mini-header">
          <span>电平与声学参数 ({showProcessed && processedMetrics ? 'AU 优化后' : '原始干声'})</span>
          {metrics && metrics.clippingSamples > 0 ? (
            <span className="badge-danger">削波警告 ({metrics.clippingSamples})</span>
          ) : (
            <span className="badge-ok">无削波 · 安全</span>
          )}
        </div>

        {/* Horizontal Studio VU / Peak Meter */}
        <div className="vu-meter-block">
          <div className="vu-row">
            <span className="vu-label">PEAK</span>
            <div className="vu-track">
              <div
                className="vu-fill-peak"
                style={{ width: `${dbToPercent(isActive ? livePeakDb : (metrics?.peakDb ?? MIN_DB))}%` }}
              />
              {isActive && peakHoldDb > -60 && (
                <div
                  className="vu-peak-hold"
                  style={{ left: `${dbToPercent(peakHoldDb)}%` }}
                />
              )}
            </div>
            <span className="vu-val">
              {fmtDb(isActive ? livePeakDb : metrics?.peakDb)}
            </span>
          </div>
          <div className="vu-row">
            <span className="vu-label">RMS</span>
            <div className="vu-track">
              <div
                className="vu-fill-rms"
                style={{ width: `${dbToPercent(isActive ? liveRmsDb : (metrics?.rmsDb ?? MIN_DB))}%` }}
              />
            </div>
            <span className="vu-val">
              {fmtDb(isActive ? liveRmsDb : metrics?.rmsDb)}
            </span>
          </div>
          <div className="vu-scale">
            <span>-60</span>
            <span>-48</span>
            <span>-36</span>
            <span>-24</span>
            <span>-12</span>
            <span>-6</span>
            <span className="vu-red">0 dBFS</span>
          </div>
        </div>

        {/* Key Numeric Readouts */}
        <div className="param-pills">
          <div className="param-pill">
            <span className="pill-label">响度 (LUFS)</span>
            <span className="pill-value accent-cyan">
              {metrics && metrics.lufs > -85 ? `${metrics.lufs.toFixed(1)} LUFS` : '--'}
            </span>
          </div>
          <div className="param-pill">
            <span className="pill-label">峰值 (Peak)</span>
            <span className="pill-value">
              {fmtDb(metrics?.peakDb)}
            </span>
          </div>
          <div className="param-pill">
            <span className="pill-label">底噪 (Noise)</span>
            <span className="pill-value accent-emerald">
              {fmtDb(metrics?.noiseFloorDb)}
            </span>
          </div>
          <div className="param-pill">
            <span className="pill-label">信噪比 (SNR)</span>
            <span className="pill-value">
              {metrics ? `${metrics.snrDb.toFixed(1)} dB` : '--'}
            </span>
          </div>
          <div className="param-pill">
            <span className="pill-label">采样率</span>
            <span className="pill-value">
              {metrics ? `${(metrics.sampleRate / 1000).toFixed(1)} kHz` : '48.0 kHz'}
            </span>
          </div>
          <div className="param-pill">
            <span className="pill-label">时长</span>
            <span className="pill-value">
              {metrics ? `${metrics.duration.toFixed(2)} s` : '0.00 s'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
