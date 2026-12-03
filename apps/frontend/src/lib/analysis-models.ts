export interface AnalysisModelOption {
  id: string;
  label: string;
  available: boolean;
}

// Replace this catalogue with server capabilities when per-task routing is ready.
// Only the server default is executable today; do not send preview IDs to the API.
export const analysisModels: AnalysisModelOption[] = [
  { id: "server-default", label: "Текущая модель сервера", available: true },
  { id: "qwen", label: "Qwen — скоро", available: false },
  { id: "llama", label: "Llama — скоро", available: false },
  { id: "mistral", label: "Mistral — скоро", available: false },
];
