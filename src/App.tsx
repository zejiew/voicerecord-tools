import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crop,
  Headphones,
  Keyboard,
  Mic,
  Pause,
  Play,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AuEffectParams,
  SelectionRange,
  SpectralNoiseProfile,
  TakeItem,
} from './types/audio';
import {
  AU_PRESETS,
  createDefaultParams,
  renderAuProcessedBuffer,
} from './audio/auProcessor';
import {
  analyzeAudioBuffer,
  captureNoiseProfile,
  cropAudioBuffer,
  encodeWavBlob,
  generateDemoVoiceBuffer,
  trimSilenceBuffer,
} from './audio/dspUtils';
import { StudioRecorderEngine, type MicDeviceOption } from './audio/recorderEngine';
import { WaveformCanvas } from './components/WaveformCanvas';
import { SpectrumMeterPanel } from './components/SpectrumMeterPanel';
import { AuEffectsRack } from './components/AuEffectsRack';
import { TeleprompterPanel } from './components/TeleprompterPanel';
import { TakesSidebar } from './components/TakesSidebar';

function formatClock(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00.00';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

export function App() {
  // Recording state
  const recorderRef = useRef<StudioRecorderEngine | null>(null);
  const [devices, setDevices] = useState<MicDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [studioRawMode, setStudioRawMode] = useState<boolean>(true);
  const [inputGain, setInputGain] = useState<number>(1.0);
  const [monitor, setMonitor] = useState<boolean>(false);

  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isRecPaused, setIsRecPaused] = useState<boolean>(false);
  const [recDuration, setRecDuration] = useState<number>(0);
  const [livePeaks, setLivePeaks] = useState<number[]>([]);
  const [liveAnalyser, setLiveAnalyser] = useState<AnalyserNode | null>(null);

  // Takes & active buffer state
  const [takes, setTakes] = useState<TakeItem[]>([]);
  const [activeTakeId, setActiveTakeId] = useState<string | null>(null);
  const activeTake = takes.find((t) => t.id === activeTakeId) || null;

  // AU Effects state
  const [auParams, setAuParams] = useState<AuEffectParams>(createDefaultParams);
  const [activePresetId, setActivePresetId] = useState<string>('broadcast');
  const [noiseProfile, setNoiseProfile] = useState<SpectralNoiseProfile | null>(null);
  const [showProcessed, setShowProcessed] = useState<boolean>(true);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  // Playback & Editor state
  const playCtxRef = useRef<AudioContext | null>(null);
  const playSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartTimeRef = useRef<number>(0);
  const playOffsetRef = useRef<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [selection, setSelection] = useState<SelectionRange | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('就绪 · 支持麦克风无损录制、音频导入与 AU 人声优化（按 ? 查看快捷键）');

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize recorder engine & microphone list
  useEffect(() => {
    const engine = new StudioRecorderEngine();
    recorderRef.current = engine;
    engine.listInputDevices().then((list) => {
      setDevices(list);
      if (list.length > 0) setSelectedDeviceId(list[0].deviceId);
    });
    return () => {
      engine.stopCleanup();
      stopPlayback();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update live input gain / monitor
  useEffect(() => {
    recorderRef.current?.setInputGain(inputGain);
  }, [inputGain]);

  useEffect(() => {
    recorderRef.current?.setMonitor(monitor);
  }, [monitor]);

  const stopPlayback = useCallback(() => {
    try {
      playSourceRef.current?.stop();
      playSourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    playSourceRef.current = null;
    setIsPlaying(false);
    if (!isRecording) {
      setLiveAnalyser(null);
    }
  }, [isRecording]);

  // Playback time ticker
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    const tick = () => {
      const ctx = playCtxRef.current;
      const buf = showProcessed && activeTake?.processedBuffer
        ? activeTake.processedBuffer
        : activeTake?.rawBuffer;
      if (ctx && buf) {
        const elapsed = ctx.currentTime - playStartTimeRef.current;
        const pos = playOffsetRef.current + elapsed;
        const endLimit = selection ? selection.end : buf.duration;
        if (pos >= endLimit) {
          setCurrentTime(selection ? selection.start : 0);
          stopPlayback();
          return;
        }
        setCurrentTime(pos);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, activeTake, showProcessed, selection, stopPlayback]);

  // Helper: render AU optimization for a given take
  const processTake = useCallback(
    async (take: TakeItem, paramsToUse: AuEffectParams, profileToUse: SpectralNoiseProfile | null) => {
      setIsProcessing(true);
      setStatusMsg('正在执行 AU 声音优化 (频谱降噪 → 噪声门 → 齿音消除 → 均衡 → 动态压缩 → 响度标准化)...');
      try {
        const processed = await renderAuProcessedBuffer(take.rawBuffer, paramsToUse, profileToUse);
        const processedMetrics = analyzeAudioBuffer(processed);
        setTakes((prev) =>
          prev.map((item) =>
            item.id === take.id
              ? { ...item, processedBuffer: processed, processedMetrics }
              : item
          )
        );
        setShowProcessed(!paramsToUse.bypassAll);
        setStatusMsg(
          `AU 渲染完成 · 响度 ${processedMetrics.lufs.toFixed(1)} LUFS · 峰值 ${processedMetrics.peakDb.toFixed(1)} dBFS · 底噪 ${processedMetrics.noiseFloorDb.toFixed(1)} dB`
        );
      } catch (err) {
        console.error(err);
        setStatusMsg('AU 渲染失败，请重试');
      } finally {
        setIsProcessing(false);
      }
    },
    []
  );

  // Add a new AudioBuffer as a Take and auto-apply current AU rack
  const addNewTake = useCallback(
    async (name: string, buffer: AudioBuffer) => {
      const rawMetrics = analyzeAudioBuffer(buffer);
      const id = `take-${Date.now()}`;
      const newTake: TakeItem = {
        id,
        name,
        createdAt: Date.now(),
        rawBuffer: buffer,
        processedBuffer: null,
        rawMetrics,
        processedMetrics: null,
        starred: false,
      };
      setTakes((prev) => [newTake, ...prev]);
      setActiveTakeId(id);
      setCurrentTime(0);
      setSelection(null);
      await processTake(newTake, auParams, noiseProfile);
    },
    [auParams, noiseProfile, processTake]
  );

  // Start / Stop Recording
  const handleStartRecord = async () => {
    stopPlayback();
    setLivePeaks([]);
    setRecDuration(0);
    setSelection(null);

    try {
      const engine = recorderRef.current!;
      await engine.start(
        {
          deviceId: selectedDeviceId || undefined,
          studioRawMode,
          inputGain,
          monitor,
        },
        (peak, _rms, durSec) => {
          setRecDuration(durSec);
          setLivePeaks((prev) => {
            const next = prev.length > 600 ? prev.slice(-599) : prev;
            return [...next, peak];
          });
        }
      );

      // Refresh device labels after permission grant
      engine.listInputDevices().then((list) => {
        if (list.length > 0) setDevices(list);
      });

      setLiveAnalyser(engine.getAnalyser());
      setIsRecording(true);
      setIsRecPaused(false);
      setStatusMsg('正在录制 48kHz 无损 PCM 人声...');
    } catch (err) {
      console.error(err);
      setStatusMsg('无法访问麦克风：请检查浏览器麦克风权限或插入麦克风设备（也可点击「加载演示干声」体验）');
    }
  };

  const handleToggleRecPause = () => {
    const next = !isRecPaused;
    setIsRecPaused(next);
    recorderRef.current?.setPaused(next);
    setStatusMsg(next ? '录音已暂停' : '继续录音中...');
  };

  const handleStopRecord = async () => {
    const engine = recorderRef.current;
    if (!engine) return;
    setIsRecording(false);
    setIsRecPaused(false);
    setLiveAnalyser(null);

    const buffer = await engine.stop();
    if (buffer && buffer.duration > 0.05) {
      const idx = takes.length + 1;
      await addNewTake(`配音片段 #${idx}`, buffer);
    } else {
      setStatusMsg('录音时长过短，未保存');
    }
  };

  // Playback control (supports A/B toggle & selection loop)
  const startPlayback = async (overrideShowProcessed?: boolean, startAt?: number) => {
    if (!activeTake || isRecording) return;
    stopPlayback();

    const useProcessed = overrideShowProcessed ?? showProcessed;
    const buf = useProcessed && activeTake.processedBuffer
      ? activeTake.processedBuffer
      : activeTake.rawBuffer;

    if (!playCtxRef.current || playCtxRef.current.state === 'closed') {
      playCtxRef.current = new AudioContext({ sampleRate: buf.sampleRate });
    }
    const ctx = playCtxRef.current;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;

    src.connect(analyser);
    analyser.connect(ctx.destination);

    const offset = startAt !== undefined
      ? startAt
      : selection
        ? selection.start
        : currentTime >= buf.duration - 0.05
          ? 0
          : currentTime;
    const playDur = selection ? Math.max(0.05, selection.end - offset) : undefined;

    playSourceRef.current = src;
    playStartTimeRef.current = ctx.currentTime;
    playOffsetRef.current = offset;
    setLiveAnalyser(analyser);
    setIsPlaying(true);

    if (playDur !== undefined) {
      src.start(0, offset, playDur);
    } else {
      src.start(0, offset);
    }
  };

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlayback();
    }
  };

  // Instant A/B comparison switch (even while playing!)
  const handleToggleAB = (nextProcessed: boolean) => {
    setShowProcessed(nextProcessed);
    if (isPlaying) {
      startPlayback(nextProcessed, currentTime);
    }
  };

  // Import local audio file
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopPlayback();
    setStatusMsg(`正在解码音频文件：${file.name}...`);
    try {
      const arrayBuf = await file.arrayBuffer();
      const tmpCtx = new AudioContext();
      const decoded = await tmpCtx.decodeAudioData(arrayBuf);
      await tmpCtx.close();
      await addNewTake(file.name.replace(/\.[^.]+$/, ''), decoded);
    } catch (err) {
      console.error(err);
      setStatusMsg('音频解码失败，请确认文件格式为 WAV / MP3 / M4A / OGG');
    } finally {
      e.target.value = '';
    }
  };

  // Load synthetic demo voiceover with room noise + sibilance
  const handleLoadDemo = async () => {
    stopPlayback();
    const tmpCtx = new OfflineAudioContext(1, 48000, 48000);
    const demoBuf = generateDemoVoiceBuffer(tmpCtx);
    await addNewTake('演示配音干声 (含底噪/齿音)', demoBuf);
  };

  // AU Preset Selection
  const handleSelectPreset = async (presetId: string) => {
    const found = AU_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(presetId);
    const cloned: AuEffectParams = JSON.parse(JSON.stringify(found.params));
    setAuParams(cloned);
    if (activeTake) {
      await processTake(activeTake, cloned, noiseProfile);
    }
  };

  // Capture Noise Print from selected region
  const handleCaptureNoisePrint = () => {
    if (!activeTake || !selection) return;
    const profile = captureNoiseProfile(activeTake.rawBuffer, selection.start, selection.end);
    setNoiseProfile(profile);
    setStatusMsg(`已捕捉噪声样本 (${profile.sourceLabel}) · 点击「应用并渲染优化」生效`);
  };

  // Auto Trim Silence
  const handleTrimSilence = async () => {
    if (!activeTake) return;
    stopPlayback();
    const tmpCtx = new OfflineAudioContext(1, 1, activeTake.rawBuffer.sampleRate);
    const trimmed = trimSilenceBuffer(tmpCtx, activeTake.rawBuffer, -42, 0.08);
    const rawMetrics = analyzeAudioBuffer(trimmed);
    const updated: TakeItem = { ...activeTake, rawBuffer: trimmed, rawMetrics };
    setTakes((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setSelection(null);
    setCurrentTime(0);
    await processTake(updated, auParams, noiseProfile);
    setStatusMsg(`已自动裁剪首尾静音，当前时长 ${trimmed.duration.toFixed(2)}s`);
  };

  // Crop to Selection
  const handleCropSelection = async () => {
    if (!activeTake || !selection) return;
    stopPlayback();
    const tmpCtx = new OfflineAudioContext(1, 1, activeTake.rawBuffer.sampleRate);
    const cropped = cropAudioBuffer(tmpCtx, activeTake.rawBuffer, selection.start, selection.end);
    const rawMetrics = analyzeAudioBuffer(cropped);
    const updated: TakeItem = { ...activeTake, rawBuffer: cropped, rawMetrics };
    setTakes((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setSelection(null);
    setCurrentTime(0);
    await processTake(updated, auParams, noiseProfile);
    setStatusMsg(`已保留选区片段，当前时长 ${cropped.duration.toFixed(2)}s`);
  };

  // Export WAV
  const handleExportWav = (take: TakeItem, bitDepth: 16 | 24, processed: boolean) => {
    const buf = processed && take.processedBuffer ? take.processedBuffer : take.rawBuffer;
    const blob = encodeWavBlob(buf, bitDepth);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${take.name}_${processed ? 'AU优化' : '干声'}_${bitDepth}bit.wav`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMsg(`已导出 ${bitDepth}-bit 无损 WAV：${a.download}`);
  };

  const activeDuration = activeTake
    ? (showProcessed && activeTake.processedBuffer
        ? activeTake.processedBuffer.duration
        : activeTake.rawBuffer.duration)
    : 0;

  // Global DAW Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        if (showShortcutsModal) {
          setShowShortcutsModal(false);
          return;
        }
        if (selection) {
          setSelection(null);
          return;
        }
      }

      if (isEditable) return;

      // ? or H -> toggle shortcut cheatsheet
      if (e.key === '?' || e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
        return;
      }

      // Space -> Play / Pause playback
      if (e.code === 'Space') {
        e.preventDefault();
        if (!isRecording && activeTake) {
          handleTogglePlay();
        }
        return;
      }

      // R -> Start / Stop Recording
      if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (isRecording) {
          handleStopRecord();
        } else {
          handleStartRecord();
        }
        return;
      }

      // P -> Pause / Resume Recording
      if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey) {
        if (isRecording) {
          e.preventDefault();
          handleToggleRecPause();
        }
        return;
      }

      // A / B / Tab -> Instant A/B comparison
      if (e.key.toLowerCase() === 'a' && !e.ctrlKey && !e.metaKey && activeTake) {
        e.preventDefault();
        handleToggleAB(false);
        return;
      }
      if (e.key.toLowerCase() === 'b' && !e.ctrlKey && !e.metaKey && activeTake?.processedBuffer) {
        e.preventDefault();
        handleToggleAB(true);
        return;
      }
      if (e.key === 'Tab' && activeTake?.processedBuffer) {
        e.preventDefault();
        handleToggleAB(!showProcessed);
        return;
      }

      // Ctrl+Enter or E -> Apply & Render AU processing
      if (((e.ctrlKey || e.metaKey) && e.key === 'Enter') || (e.key.toLowerCase() === 'e' && !e.ctrlKey && !e.metaKey)) {
        if (activeTake && !isProcessing && !isRecording) {
          e.preventDefault();
          stopPlayback();
          processTake(activeTake, auParams, noiseProfile);
        }
        return;
      }

      // + / = and - -> Waveform Zoom
      if (e.key === '=' || e.key === '+') {
        e.preventDefault();
        setZoom((z) => Math.min(8, Number((z * 1.5).toFixed(2))));
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(1, Number((z / 1.5).toFixed(2))));
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="studio-shell">
      {/* Top Studio Header */}
      <header className="studio-header">
        <div className="brand-block">
          <div className="brand-icon">
            <img src="./app-icon.png" alt="VoxStudio AU" className="brand-icon-img" />
          </div>
          <div>
            <div className="brand-title-row">
              <h1 className="brand-title">VoxStudio AU · 配音辅助录音与优化工作站</h1>
              <span className="author-signature">构建by星汐&amp;zejiew</span>
            </div>
            <p className="brand-sub">{statusMsg}</p>
          </div>
        </div>

        <div className="header-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={handleFileImport}
          />
          <button
            className="btn-subtle"
            onClick={() => setShowShortcutsModal(true)}
            title="查看全局快捷键 (按 ? 键)"
          >
            <Keyboard size={14} />
            快捷键
          </button>
          <button className="btn-subtle" onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} />
            导入音频
          </button>
          <button className="btn-subtle" onClick={handleLoadDemo}>
            <Sparkles size={14} />
            加载演示干声
          </button>
        </div>
      </header>

      {/* Main 3-Column Studio Workspace */}
      <div className="studio-main">
        {/* Left Sidebar: Takes Library */}
        <aside className="studio-left">
          <TakesSidebar
            takes={takes}
            activeTakeId={activeTakeId}
            onSelectTake={(id) => {
              stopPlayback();
              setActiveTakeId(id);
              setCurrentTime(0);
              setSelection(null);
            }}
            onToggleStar={(id) =>
              setTakes((prev) =>
                prev.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t))
              )
            }
            onDeleteTake={(id) => {
              if (id === activeTakeId) stopPlayback();
              setTakes((prev) => {
                const next = prev.filter((t) => t.id !== id);
                if (id === activeTakeId) {
                  setActiveTakeId(next[0]?.id || null);
                }
                return next;
              });
            }}
            onExportWav={handleExportWav}
          />
        </aside>

        {/* Center Main Deck: Transport + Waveform + Spectrum + AU Rack */}
        <main className="studio-center">
          {/* Transport & Mic Control Bar */}
          <section className="transport-bar">
            <div className="transport-left">
              {!isRecording ? (
                <button className="btn-record" onClick={handleStartRecord}>
                  <Mic size={16} />
                  开始录音
                </button>
              ) : (
                <>
                  <button className="btn-rec-stop" onClick={handleStopRecord}>
                    <Square size={15} fill="currentColor" />
                    停止并保存
                  </button>
                  <button className="btn-subtle" onClick={handleToggleRecPause}>
                    {isRecPaused ? <Play size={14} /> : <Pause size={14} />}
                    {isRecPaused ? '继续' : '暂停'}
                  </button>
                </>
              )}

              <div className="divider-v" />

              <button
                className="btn-play"
                disabled={!activeTake || isRecording}
                onClick={handleTogglePlay}
              >
                {isPlaying ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                {isPlaying ? '暂停' : '试听'}
              </button>

              {/* A/B Comparison Switch */}
              <div className="ab-switch" title="即时对比原始干声与 AU 优化效果">
                <button
                  className={!showProcessed ? 'active' : ''}
                  disabled={!activeTake}
                  onClick={() => handleToggleAB(false)}
                >
                  A 原始干声
                </button>
                <button
                  className={showProcessed ? 'active cyan' : ''}
                  disabled={!activeTake || !activeTake.processedBuffer}
                  onClick={() => handleToggleAB(true)}
                >
                  B AU优化
                </button>
              </div>

              <div className="timecode-box">
                {isRecording ? formatClock(recDuration) : formatClock(currentTime)}
                <span className="timecode-total">
                  / {isRecording ? 'REC' : formatClock(activeDuration)}
                </span>
              </div>
            </div>

            <div className="transport-right">
              <div className="mic-setting" title="选择麦克风输入设备">
                <SlidersHorizontal size={13} />
                <select
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={isRecording}
                >
                  {devices.length === 0 ? (
                    <option value="">默认麦克风</option>
                  ) : (
                    devices.map((d) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="mic-setting" title="麦克风输入增益">
                <Volume2 size={13} />
                <input
                  type="range"
                  min={0.2}
                  max={2.5}
                  step={0.05}
                  value={inputGain}
                  onChange={(e) => setInputGain(Number(e.target.value))}
                  style={{ width: 64 }}
                />
                <span className="mini-num">{Math.round(inputGain * 100)}%</span>
              </div>

              <button
                className={`btn-xs ${monitor ? 'btn-active-cyan' : ''}`}
                onClick={() => setMonitor((v) => !v)}
                title="开启耳机实时耳返监听（请佩戴耳机防啸叫）"
              >
                <Headphones size={13} />
                监听
              </button>

              <label className="raw-check" title="关闭浏览器自带的自动增益/降噪，保留专业干声供 AU 处理">
                <input
                  type="checkbox"
                  checked={studioRawMode}
                  disabled={isRecording}
                  onChange={(e) => setStudioRawMode(e.target.checked)}
                />
                <span>纯净干声采集</span>
              </label>
            </div>
          </section>

          {/* Waveform Editor Card */}
          <section className="waveform-card">
            <div className="waveform-toolbar">
              <div className="waveform-toolbar-left">
                <span className="section-label">
                  波形监视器 {activeTake ? `· ${activeTake.name}` : ''}
                </span>
                {selection && (
                  <span className="selection-badge">
                    选区: {selection.start.toFixed(2)}s - {selection.end.toFixed(2)}s (
                    {(selection.end - selection.start).toFixed(2)}s)
                  </span>
                )}
                {showProcessed && activeTake?.processedBuffer && !isRecording && (
                  <span className="legend-hint">
                    <i className="dot-cyan" /> AU优化波形
                    <i className="dot-gray" /> 原始干声轮廓
                  </span>
                )}
              </div>

              <div className="waveform-toolbar-right">
                <button
                  className="btn-xs"
                  disabled={!activeTake || isRecording}
                  onClick={handleTrimSilence}
                  title="自动切除首尾静音片段"
                >
                  <Scissors size={12} />
                  去首尾静音
                </button>
                <button
                  className="btn-xs"
                  disabled={!activeTake || !selection || isRecording}
                  onClick={handleCropSelection}
                  title="仅保留当前拖选的波形区间"
                >
                  <Crop size={12} />
                  裁剪保留选区
                </button>
                <div className="divider-v" />
                <button
                  className="btn-xs"
                  onClick={() => setZoom((z) => Math.max(1, Number((z / 1.5).toFixed(2))))}
                  disabled={zoom <= 1}
                  title="缩小波形"
                >
                  <ZoomOut size={13} />
                </button>
                <span className="mini-num">{zoom.toFixed(1)}x</span>
                <button
                  className="btn-xs"
                  onClick={() => setZoom((z) => Math.min(8, Number((z * 1.5).toFixed(2))))}
                  disabled={zoom >= 8}
                  title="放大波形"
                >
                  <ZoomIn size={13} />
                </button>
              </div>
            </div>

            <WaveformCanvas
              rawBuffer={activeTake?.rawBuffer || null}
              processedBuffer={activeTake?.processedBuffer || null}
              showProcessed={showProcessed}
              isRecording={isRecording}
              livePeaks={livePeaks}
              currentTime={currentTime}
              duration={activeDuration}
              selection={selection}
              zoom={zoom}
              onSeek={(t) => {
                setCurrentTime(t);
                if (isPlaying) startPlayback(showProcessed, t);
              }}
              onSelectRange={setSelection}
            />
          </section>

          {/* Spectrum Analyzer & Telemetry Metrics */}
          <SpectrumMeterPanel
            analyser={liveAnalyser}
            isActive={isRecording || isPlaying}
            rawMetrics={activeTake?.rawMetrics || null}
            processedMetrics={activeTake?.processedMetrics || null}
            showProcessed={showProcessed}
          />

          {/* Adobe Audition-style Effects Rack */}
          <AuEffectsRack
            params={auParams}
            activePresetId={activePresetId}
            noiseProfile={noiseProfile}
            selection={selection}
            isProcessing={isProcessing}
            hasAudio={Boolean(activeTake)}
            onChangeParams={(next) => {
              setAuParams(next);
              setActivePresetId('custom');
            }}
            onSelectPreset={handleSelectPreset}
            onCaptureNoisePrint={handleCaptureNoisePrint}
            onClearNoisePrint={() => {
              setNoiseProfile(null);
              setStatusMsg('已清除手动噪声样本，将恢复自动底噪分析');
            }}
            onApplyProcess={() => {
              if (activeTake) {
                stopPlayback();
                processTake(activeTake, auParams, noiseProfile);
              }
            }}
          />
        </main>

        {/* Right Sidebar: Teleprompter */}
        <aside className="studio-right">
          <TeleprompterPanel />
        </aside>
      </div>

      {/* Keyboard Shortcuts Cheatsheet Modal */}
      {showShortcutsModal && (
        <div className="modal-backdrop" onClick={() => setShowShortcutsModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="panel-title">
                <Keyboard size={16} className="accent-cyan" />
                <span>配音工作站快捷键一览</span>
              </div>
              <button className="icon-btn" onClick={() => setShowShortcutsModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="shortcut-grid">
              {[
                { keys: ['Space'], desc: '播放 / 暂停试听' },
                { keys: ['R'], desc: '开始 / 停止并保存录音' },
                { keys: ['P'], desc: '录音中暂停 / 继续' },
                { keys: ['A', 'B'], desc: '切换原始干声 (A) / AU 优化 (B)' },
                { keys: ['Tab'], desc: '在 A / B 效果间即时切换对比' },
                { keys: ['E', 'Ctrl+Enter'], desc: '立即应用并渲染 AU 声音优化' },
                { keys: ['+', '-'], desc: '放大 / 缩小波形视图' },
                { keys: ['Esc'], desc: '清除波形选区 / 关闭弹窗' },
                { keys: ['?', 'H'], desc: '打开 / 关闭本快捷键面板' },
              ].map((item) => (
                <div key={item.desc} className="shortcut-row">
                  <span className="shortcut-desc">{item.desc}</span>
                  <div className="shortcut-keys">
                    {item.keys.map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="modal-footer-hint">
              提示：正在编辑提词器台词或输入框时，快捷键会自动暂停以免误触发。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
