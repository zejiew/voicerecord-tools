import React, { useEffect, useRef, useState } from 'react';
import type { SelectionRange } from '../types/audio';

interface WaveformCanvasProps {
  rawBuffer: AudioBuffer | null;
  processedBuffer: AudioBuffer | null;
  showProcessed: boolean;
  isRecording: boolean;
  livePeaks: number[];
  currentTime: number;
  duration: number;
  selection: SelectionRange | null;
  zoom: number;
  onSeek: (timeSec: number) => void;
  onSelectRange: (range: SelectionRange | null) => void;
}

function formatTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00.0';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  rawBuffer,
  processedBuffer,
  showProcessed,
  isRecording,
  livePeaks,
  currentTime,
  duration,
  selection,
  zoom,
  onSeek,
  onSelectRange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 900, height: 220 });
  const dragStartRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);

  // Observe container resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(180, Math.floor(entry.contentRect.height));
        setCanvasSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Draw waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const width = Math.floor(canvasSize.width * Math.max(1, zoom));
    const height = canvasSize.height;

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const rulerH = 24;
    const waveTop = rulerH;
    const waveH = height - rulerH;
    const midY = waveTop + waveH / 2;

    // Background
    ctx.fillStyle = '#0c0f15';
    ctx.fillRect(0, 0, width, height);

    // Ruler background
    ctx.fillStyle = '#131822';
    ctx.fillRect(0, 0, width, rulerH);
    ctx.strokeStyle = '#232c3d';
    ctx.beginPath();
    ctx.moveTo(0, rulerH);
    ctx.lineTo(width, rulerH);
    ctx.stroke();

    // Horizontal dB grid lines
    const dbLevels = [
      { label: '0 dB', amp: 1.0, color: 'rgba(255, 82, 82, 0.22)' },
      { label: '-6 dB', amp: 0.5, color: 'rgba(148, 163, 184, 0.12)' },
      { label: '-12 dB', amp: 0.25, color: 'rgba(148, 163, 184, 0.08)' },
    ];
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    for (const lvl of dbLevels) {
      const offset = (waveH / 2 - 6) * lvl.amp;
      ctx.strokeStyle = lvl.color;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(0, midY - offset);
      ctx.lineTo(width, midY - offset);
      ctx.moveTo(0, midY + offset);
      ctx.lineTo(width, midY + offset);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.fillText(lvl.label, 6, midY - offset + 8);
    }

    // Center 0-line
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.2)';
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Mode A: Live Recording Scrolling Peaks
    if (isRecording) {
      const barW = 4;
      const gap = 2;
      const step = barW + gap;
      const maxBars = Math.floor((width - 20) / step);
      const visible = livePeaks.slice(-maxBars);

      for (let i = 0; i < visible.length; i++) {
        const amp = Math.min(1, visible[i]);
        const h = Math.max(2, amp * (waveH - 16));
        const x = 10 + i * step;
        const isClip = amp >= 0.96;
        ctx.fillStyle = isClip ? '#ff5252' : '#ff3d71';
        ctx.fillRect(x, midY - h / 2, barW, h);
      }

      // Live indicator label
      ctx.fillStyle = '#ff3d71';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.fillText('● LIVE RECORDING', 12, 12);
      return;
    }

    // Mode B: Static Buffer Waveform
    const activeBuffer = showProcessed && processedBuffer ? processedBuffer : rawBuffer;
    if (!activeBuffer) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('点击上方「开始录音」、导入音频文件，或点击「加载演示干声」体验 AU 波形与人声优化', width / 2, midY);
      ctx.textAlign = 'left';
      return;
    }

    // Draw time ruler ticks
    const totalDur = activeBuffer.duration || 1;
    const pixelsPerSec = width / totalDur;
    let tickStep = 1;
    if (pixelsPerSec < 35) tickStep = 5;
    else if (pixelsPerSec < 70) tickStep = 2;
    else if (pixelsPerSec > 260) tickStep = 0.2;
    else if (pixelsPerSec > 140) tickStep = 0.5;

    ctx.fillStyle = '#8b9bb4';
    ctx.strokeStyle = '#2c384e';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let t = 0; t <= totalDur; t += tickStep) {
      const x = (t / totalDur) * width;
      ctx.beginPath();
      ctx.moveTo(x, rulerH - 6);
      ctx.lineTo(x, rulerH);
      ctx.stroke();
      ctx.fillText(formatTime(t), x + 3, 11);
    }

    // Draw selection highlight
    if (selection && selection.end > selection.start) {
      const sx = (selection.start / totalDur) * width;
      const ex = (selection.end / totalDur) * width;
      ctx.fillStyle = 'rgba(0, 229, 255, 0.14)';
      ctx.fillRect(sx, waveTop, ex - sx, waveH);
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.75)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, waveTop);
      ctx.lineTo(sx, height);
      ctx.moveTo(ex, waveTop);
      ctx.lineTo(ex, height);
      ctx.stroke();
    }

    // Helper to draw a buffer's min/max waveform envelope
    const drawBufferWave = (
      buf: AudioBuffer,
      fillColor: string,
      clipColor: string | null
    ) => {
      const data = buf.getChannelData(0);
      const samplesPerPx = Math.max(1, Math.floor(data.length / width));
      const halfH = waveH / 2 - 6;

      ctx.fillStyle = fillColor;
      for (let x = 0; x < width; x++) {
        const startIdx = Math.floor((x / width) * data.length);
        const endIdx = Math.min(data.length, startIdx + samplesPerPx);
        let min = 1;
        let max = -1;
        for (let i = startIdx; i < endIdx; i++) {
          const s = data[i];
          if (s < min) min = s;
          if (s > max) max = s;
        }
        if (min > max) {
          min = 0;
          max = 0;
        }
        const yTop = midY - max * halfH;
        const yBot = midY - min * halfH;
        const barH = Math.max(1.5, yBot - yTop);

        if (clipColor && (max >= 0.99 || min <= -0.99)) {
          ctx.fillStyle = clipColor;
          ctx.fillRect(x, yTop, 1, barH);
          ctx.fillStyle = fillColor;
        } else {
          ctx.fillRect(x, yTop, 1, barH);
        }
      }
    };

    // If showing processed, render raw ghost waveform underneath for A/B visual diff!
    if (showProcessed && processedBuffer && rawBuffer) {
      drawBufferWave(rawBuffer, 'rgba(148, 163, 184, 0.24)', null);
      drawBufferWave(processedBuffer, '#00e5ff', '#ff5252');
    } else {
      drawBufferWave(activeBuffer, '#38bdf8', '#ff5252');
    }

    // Draw playhead cursor
    if (duration > 0) {
      const px = Math.min(width, Math.max(0, (currentTime / duration) * width));
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, height);
      ctx.stroke();

      // Playhead triangle
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(px - 5, 0);
      ctx.lineTo(px + 5, 0);
      ctx.lineTo(px, 8);
      ctx.closePath();
      ctx.fill();
    }
  }, [
    rawBuffer,
    processedBuffer,
    showProcessed,
    isRecording,
    livePeaks,
    currentTime,
    duration,
    selection,
    zoom,
    canvasSize,
  ]);

  const xToTime = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas || duration <= 0) return 0;
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * duration;
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (isRecording || duration <= 0) return;
    const t = xToTime(e.clientX);
    dragStartRef.current = t;
    isDraggingRef.current = true;
    onSeek(t);
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingRef.current || dragStartRef.current === null) return;
    const t = xToTime(e.clientX);
    const start = Math.min(dragStartRef.current, t);
    const end = Math.max(dragStartRef.current, t);
    if (end - start > 0.03) {
      onSelectRange({ start, end });
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (!isDraggingRef.current || dragStartRef.current === null) return;
    const t = xToTime(e.clientX);
    if (Math.abs(t - dragStartRef.current) <= 0.03) {
      onSelectRange(null);
      onSeek(t);
    }
    isDraggingRef.current = false;
    dragStartRef.current = null;
  };

  return (
    <div
      ref={containerRef}
      className="waveform-scroll-container"
      onMouseLeave={() => {
        isDraggingRef.current = false;
        dragStartRef.current = null;
      }}
    >
      <canvas
        ref={canvasRef}
        className="waveform-canvas"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
      />
    </div>
  );
};
