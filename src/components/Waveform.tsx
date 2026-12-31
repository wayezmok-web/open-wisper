import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

export type WavePhase = 'idle' | 'requesting' | 'recording' | 'processing';

interface WaveformProps {
  phase: WavePhase;
  analyserRef: RefObject<AnalyserNode | null>;
  /** Live level 0 to 1 for recorders that have no analyser (Android native). */
  levelSource?: () => number;
}

const BAR_COUNT = 52;
const IDLE_HEIGHTS = Array.from({ length: BAR_COUNT }, (_, index) => {
  const x = index / (BAR_COUNT - 1);
  const envelope = Math.pow(Math.sin(Math.PI * x), 0.7);
  const texture = 0.45 + 0.3 * Math.sin(index * 0.72 + 1.2) + 0.25 * Math.sin(index * 0.27);
  return Math.max(0.1, envelope * (0.35 + 0.55 * Math.abs(texture)));
});

/**
 * Canvas waveform. It shows a quiet resting shape while idle and live mic energy
 * while recording. Drawing is kept inside requestAnimationFrame so React does
 * not re-render on every audio frame.
 */
export function Waveform({ phase, analyserRef, levelSource }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelSourceRef = useRef(levelSource);
  levelSourceRef.current = levelSource;
  const levelsRef = useRef<number[]>(IDLE_HEIGHTS.map((value) => value * 0.38));
  const dimsRef = useRef({ width: 0, height: 0, dpr: 1 });
  const frameRef = useRef(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    let frequencyData: Uint8Array<ArrayBuffer> | null = null;

    function draw(time: number, schedule: boolean): void {
      const { width, height } = dimsRef.current;
      if (width <= 0 || height <= 0) return;

      context!.clearRect(0, 0, width, height);

      const gap = Math.max(2.5, Math.min(6, (width / BAR_COUNT) * 0.42));
      const barWidth = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      const middle = height / 2;

      let analyser: AnalyserNode | null = null;
      if (phase === 'recording' && analyserRef.current) {
        analyser = analyserRef.current;
        if (!frequencyData || frequencyData.length !== analyser.frequencyBinCount) {
          frequencyData = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(frequencyData);
      }

      for (let index = 0; index < BAR_COUNT; index += 1) {
        const progress = index / (BAR_COUNT - 1);
        const idle = IDLE_HEIGHTS[index];
        let target = idle * 0.38;
        let color = 'rgba(245, 240, 229, 0.24)';
        let smoothing = 0.14;

        if (phase === 'recording') {
          let value = 0;
          if (analyser && frequencyData) {
            // Focus on the part of the spectrum where the human voice lives.
            const usable = Math.min(frequencyData.length, 84);
            const mapped = Math.pow(progress, 1.55) * (usable - 1);
            const bin = Math.floor(mapped);
            const a = frequencyData[bin] ?? 0;
            const b = frequencyData[Math.min(usable - 1, bin + 1)] ?? a;
            const c = frequencyData[Math.min(usable - 1, bin + 2)] ?? a;
            const average = (a + b + c) / 3 / 255;
            value = Math.pow(average, 1.35) * 2.1;
          } else if (levelSourceRef.current) {
            const level = Math.max(0, Math.min(1, Number(levelSourceRef.current()) || 0));
            value = Math.min(1, level * 3.2) * (0.35 + 0.65 * idle);
          }
          target = Math.max(0.05, Math.min(1, value));
          color = '#FF744B';
          smoothing = 0.34;
        } else if (phase === 'processing') {
          const wave =
            (Math.sin(time * 0.004 + index * 0.42) * 0.5 + 0.5) *
            (Math.sin(time * 0.0026 - index * 0.23 + 1.3) * 0.5 + 0.5);
          target = 0.1 + 0.42 * wave * idle * 1.8;
          color = 'rgba(242, 209, 132, 0.88)';
          smoothing = 0.16;
        } else if (phase === 'requesting') {
          const shimmer = Math.sin(time * 0.005 - index * 0.35) * 0.5 + 0.5;
          target = 0.06 + 0.16 * shimmer * idle;
          color = 'rgba(245, 240, 229, 0.34)';
          smoothing = 0.14;
        }

        levelsRef.current[index] += (target - levelsRef.current[index]) * smoothing;
        const barHeight = Math.max(3, levelsRef.current[index] * (height - 14));
        const x = index * (barWidth + gap);
        const y = middle - barHeight / 2;
        const radius = Math.min(barWidth / 2, 4);

        context!.fillStyle = color;
        context!.beginPath();
        if (typeof context!.roundRect === 'function') {
          context!.roundRect(x, y, barWidth, barHeight, radius);
        } else {
          context!.rect(x, y, barWidth, barHeight);
        }
        context!.fill();
      }

      if (schedule && phase !== 'idle') {
        frameRef.current = window.requestAnimationFrame((nextTime) => draw(nextTime, true));
      }
    }

    function resize(): void {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      if (
        dimsRef.current.width === width &&
        dimsRef.current.height === height &&
        dimsRef.current.dpr === dpr
      ) {
        return;
      }
      dimsRef.current = { width, height, dpr };
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      context!.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now(), false);
    }

    if (phase === 'idle') {
      levelsRef.current = IDLE_HEIGHTS.map((value) => value * 0.38);
    }

    resize();
    draw(performance.now(), false);
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    if (phase !== 'idle') {
      frameRef.current = window.requestAnimationFrame((time) => draw(time, true));
    }

    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frameRef.current);
    };
  }, [phase, analyserRef]);

  return <canvas ref={canvasRef} className="waveform" aria-hidden="true" />;
}
