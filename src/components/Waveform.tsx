import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

export type WavePhase = 'idle' | 'requesting' | 'recording' | 'processing';

interface WaveformProps {
  phase: WavePhase;
  analyserRef: RefObject<AnalyserNode | null>;
  /** Live level 0 to 1 for recorders that have no analyser (Android native). */
  levelSource?: () => number;
}

const STRANDS = 12;
const MAX_POINTS = 64;
const TICK_MS = 40;
const STRAND_STYLES = Array.from({ length: STRANDS }, (_, strand) => {
  const k = strand / (STRANDS - 1);
  const red = Math.round(232 + 23 * k);
  const green = Math.round(93 + 45 * k);
  const blue = Math.round(4 + 27 * k);
  const alpha = ((120 + 125 * k) / 255).toFixed(3);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
});

/**
 * Fine orange mesh wave driven by the voice, like the Wispr bubble.
 * It is flat and still in silence. The quietest recent sound becomes the room
 * noise floor, so the wave follows the voice and not the background hum.
 * Drawing is kept out of React so the overlay does not re-render per frame.
 */
export function Waveform({ phase, analyserRef, levelSource }: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelSourceRef = useRef(levelSource);
  levelSourceRef.current = levelSource;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;

    const dims = { width: 0, height: 0, dpr: 1 };
    let floorDb = -50;
    let level = 0;
    let wavePhase = 0;
    let ticker = 0;
    let timeData: Uint8Array<ArrayBuffer> | null = null;

    function draw(): void {
      const { width, height } = dims;
      if (width <= 0 || height <= 0) return;
      context!.clearRect(0, 0, width, height);
      context!.lineWidth = Math.max(1, height / 45);
      const middle = height / 2;
      // Use fewer points on small bars so cheap phones keep a smooth frame rate.
      const points = Math.max(32, Math.min(MAX_POINTS, Math.round(width / 4)));

      for (let strand = 0; strand < STRANDS; strand += 1) {
        const k = strand / (STRANDS - 1);
        context!.beginPath();
        for (let point = 0; point <= points; point += 1) {
          const x = point / points;
          const envelope =
            Math.pow(Math.max(0, Math.sin(Math.PI * x)), 1.3) *
            (0.65 + 0.35 * Math.sin(14 * x - 0.7 * wavePhase));
          const wave =
            0.65 * Math.sin(19 * x - wavePhase + 3.6 * k) +
            0.35 * Math.sin(31 * x + 0.6 * wavePhase + 6 * k);
          const y = middle + height * 0.6 * level * envelope * wave * (0.45 + 0.55 * k);
          if (point === 0) context!.moveTo(0, y);
          else context!.lineTo(width * x, y);
        }
        // Deep to bright orange (#E85D04 to #FF8A1F).
        context!.strokeStyle = STRAND_STYLES[strand];
        context!.stroke();
      }
    }

    function readAmplitude(): number {
      if (phase === 'recording') {
        const analyser = analyserRef.current;
        if (analyser) {
          if (!timeData || timeData.length !== analyser.fftSize) {
            timeData = new Uint8Array(analyser.fftSize);
          }
          analyser.getByteTimeDomainData(timeData);
          let sum = 0;
          for (let index = 0; index < timeData.length; index += 1) {
            const value = (timeData[index] - 128) / 128;
            sum += value * value;
          }
          return Math.min(1, Math.sqrt(sum / timeData.length) * 2.2);
        }
        if (levelSourceRef.current) {
          const value = Number(levelSourceRef.current());
          return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
        }
        return 0;
      }
      // While the text is being made, show a gentle moving wave.
      if (phase === 'processing') return 0.3;
      return 0;
    }

    function tick(): void {
      const amplitude = readAmplitude();
      let target = 0;
      if (amplitude > 0) {
        // A recorder that is still starting reports 0. That is not the room.
        const db = 20 * Math.log10(amplitude);
        floorDb = Math.min(db, floorDb + 0.1, -30);
        target = Math.sqrt(Math.min(1, Math.max(0, (db - Math.max(floorDb, -55) - 6) / 24)));
      }
      level += (target - level) * (target > level ? 0.5 : 0.2);
      if (level < 0.02) level = 0;
      if (level > 0) wavePhase += 0.12 + 0.2 * level;
      draw();
    }

    function resize(): void {
      const rect = canvas!.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(rect.width));
      const height = Math.max(1, Math.round(rect.height));
      if (
        dims.width === width &&
        dims.height === height &&
        dims.dpr === dpr
      ) {
        return;
      }
      dims.width = width;
      dims.height = height;
      dims.dpr = dpr;
      canvas!.width = Math.round(width * dpr);
      canvas!.height = Math.round(height * dpr);
      context!.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw();
    }

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    if (phase === 'recording' || phase === 'processing') {
      tick();
      ticker = window.setInterval(tick, TICK_MS);
    } else {
      draw();
    }

    return () => {
      observer.disconnect();
      window.clearInterval(ticker);
    };
  }, [phase, analyserRef]);

  return <canvas ref={canvasRef} className="waveform" aria-hidden="true" />;
}
