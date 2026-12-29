export async function fetchBytes(
  url: string,
  { timeoutMs = 15000, attempts = 3, fresh = false }: { timeoutMs?: number; attempts?: number; fresh?: boolean } = {},
): Promise<ArrayBuffer> {
  let lastError: unknown;
  for (let i = 1; i <= attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { signal: controller.signal, ...(fresh ? { cache: "reload" as const } : {}) });
      if (response.ok) return await response.arrayBuffer();
      if ((response.status === 429 || response.status >= 500) && i < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 400 * 3 ** (i - 1)));
        continue;
      }
      throw new Error(`Request failed ${response.status} for ${url}`);
    } catch (error) {
      lastError = error;
      if (i >= attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 400 * 3 ** (i - 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
