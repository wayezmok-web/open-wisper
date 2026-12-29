export type ModelId = 'quick' | 'global';

export interface ModelOption {
  id: ModelId;
  /** Hugging Face repository that holds the browser-ready ONNX files. */
  repo: string;
  label: string;
  size: string;
  /** Undefined means Whisper should auto-detect the spoken language. */
  language?: string;
  blurb: string;
}

export const MODELS: Record<ModelId, ModelOption> = {
  quick: {
    id: 'quick',
    repo: 'onnx-community/moonshine-tiny-ONNX',
    label: 'Quick',
    size: '27 MB',
    language: 'en',
    blurb: 'Small English model that runs on phones',
  },
  global: {
    id: 'global',
    repo: 'onnx-community/whisper-tiny',
    label: 'Global',
    size: '39 MB',
    blurb: 'Any language, auto-detected',
  },
};

export const MODEL_LIST: ModelOption[] = [MODELS.quick, MODELS.global];
export const DEFAULT_MODEL: ModelId = 'quick';

export function isModelId(value: unknown): value is ModelId {
  return value === 'quick' || value === 'global';
}
