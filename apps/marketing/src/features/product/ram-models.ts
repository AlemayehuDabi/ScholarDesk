/** The model the app suggests for each amount of memory, with its download size in GB. */
export const RAM_MODELS = [
  { memory: 4, model: "Qwen3 1.7B", size: 1.1 },
  { memory: 8, model: "Qwen3 4B", size: 2.5 },
  { memory: 16, model: "Qwen3 8B", size: 5 },
  { memory: 32, model: "Qwen3 14B", size: 9 },
] as const;

export const MAX_MEMORY = 32;
export const DEFAULT_MEMORY = 8;
