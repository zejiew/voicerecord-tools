/**
 * Lossless PCM Microphone Recorder Engine with live AnalyserNode,
 * configurable input gain, studio raw mode (disabling browser AGC/EC/NS),
 * and live waveform peak callback.
 */

export interface MicDeviceOption {
  deviceId: string;
  label: string;
}

export interface RecorderOptions {
  deviceId?: string;
  studioRawMode: boolean; // true = disable browser echoCancellation/noiseSuppression/autoGainControl
  inputGain: number;      // 0.0 to 3.0
  monitor: boolean;       // live headphone monitoring
}

export class StudioRecorderEngine {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private gainNode: GainNode | null = null;
  private monitorGainNode: GainNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private chunks: Float32Array[] = [];
  private totalSamples = 0;
  private isRecording = false;
  private isPaused = false;
  private onChunkPeak?: (peak: number, rms: number, durationSec: number) => void;

  public async listInputDevices(): Promise<MicDeviceOption[]> {
    try {
      // Request temporary permission if labels are empty
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d) => d.kind === 'audioinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `麦克风设备 ${idx + 1}`,
        }));
    } catch {
      return [];
    }
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyserNode;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate || 48000;
  }

  public setInputGain(gain: number): void {
    if (this.gainNode) {
      this.gainNode.gain.value = gain;
    }
  }

  public setMonitor(enabled: boolean): void {
    if (this.monitorGainNode) {
      this.monitorGainNode.gain.value = enabled ? 0.85 : 0;
    }
  }

  public async start(
    options: RecorderOptions,
    onChunkPeak?: (peak: number, rms: number, durationSec: number) => void
  ): Promise<void> {
    this.stopCleanup();
    this.onChunkPeak = onChunkPeak;
    this.chunks = [];
    this.totalSamples = 0;

    const audioConstraints: MediaTrackConstraints = {
      echoCancellation: !options.studioRawMode,
      noiseSuppression: !options.studioRawMode,
      autoGainControl: !options.studioRawMode,
      sampleRate: 48000,
      channelCount: 1,
    };
    if (options.deviceId) {
      audioConstraints.deviceId = { exact: options.deviceId };
    }

    this.stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
    this.ctx = new AudioContext({ sampleRate: 48000 });
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this.sourceNode = this.ctx.createMediaStreamSource(this.stream);
    this.gainNode = this.ctx.createGain();
    this.gainNode.gain.value = options.inputGain;

    this.analyserNode = this.ctx.createAnalyser();
    this.analyserNode.fftSize = 2048;
    this.analyserNode.smoothingTimeConstant = 0.78;

    this.monitorGainNode = this.ctx.createGain();
    this.monitorGainNode.gain.value = options.monitor ? 0.85 : 0;

    // 4096-frame PCM capture for zero-loss WAV recording
    this.processorNode = this.ctx.createScriptProcessor(4096, 1, 1);
    const silentOut = this.ctx.createGain();
    silentOut.gain.value = 0;

    this.processorNode.onaudioprocess = (e) => {
      if (!this.isRecording || this.isPaused) return;
      const input = e.inputBuffer.getChannelData(0);
      const copy = new Float32Array(input.length);
      copy.set(input);
      this.chunks.push(copy);
      this.totalSamples += copy.length;

      let peak = 0;
      let sumSq = 0;
      for (let i = 0; i < copy.length; i++) {
        const a = Math.abs(copy[i]);
        if (a > peak) peak = a;
        sumSq += copy[i] * copy[i];
      }
      const rms = Math.sqrt(sumSq / copy.length);
      const dur = this.totalSamples / (this.ctx?.sampleRate || 48000);
      this.onChunkPeak?.(peak, rms, dur);
    };

    this.sourceNode.connect(this.gainNode);
    this.gainNode.connect(this.analyserNode);
    this.analyserNode.connect(this.processorNode);
    this.processorNode.connect(silentOut);
    silentOut.connect(this.ctx.destination);

    this.gainNode.connect(this.monitorGainNode);
    this.monitorGainNode.connect(this.ctx.destination);

    this.isRecording = true;
    this.isPaused = false;
  }

  public setPaused(paused: boolean): void {
    this.isPaused = paused;
  }

  public async stop(): Promise<AudioBuffer | null> {
    this.isRecording = false;
    const sr = this.ctx?.sampleRate || 48000;
    const total = this.totalSamples;
    const captured = this.chunks;

    this.stopCleanup();

    if (total === 0) return null;

    const offline = new OfflineAudioContext(1, total, sr);
    const buffer = offline.createBuffer(1, total, sr);
    const ch = buffer.getChannelData(0);
    let offset = 0;
    for (const chunk of captured) {
      ch.set(chunk, offset);
      offset += chunk.length;
    }
    return buffer;
  }

  public stopCleanup(): void {
    this.isRecording = false;
    this.isPaused = false;
    try {
      this.processorNode?.disconnect();
      this.analyserNode?.disconnect();
      this.monitorGainNode?.disconnect();
      this.gainNode?.disconnect();
      this.sourceNode?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.stream?.getTracks().forEach((t) => t.stop());
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {});
    }
    this.processorNode = null;
    this.analyserNode = null;
    this.monitorGainNode = null;
    this.gainNode = null;
    this.sourceNode = null;
    this.stream = null;
    this.ctx = null;
  }
}
