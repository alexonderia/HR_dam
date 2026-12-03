import { fetchWithReadRetry } from "./read-request";

export async function sessionApi<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetchWithReadRetry(`/api${path}`, { ...options, cache: "no-store", credentials: "same-origin",
    headers: options?.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json", ...options.headers } : options?.headers });
  const data = await response.json().catch(() => ({ error: "Сервис недоступен." }));
  if (!response.ok) {
    throw new Error(data.error || "Не удалось выполнить запрос.");
  }
  return data;
}
