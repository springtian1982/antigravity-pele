/**
 * Isolated zero-dependency REST client for optional BYOK Gemini API calls.
 * Uses Node.js 20+ native fetch only — never imported by core dist/ bundles.
 */

export const GEMINI_API_REVISION = '2026-05-20';
export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const NB3_MIN_TIMEOUT_MS = 300_000;

export const FORBIDDEN_GEMINI4_PARAMS = [
  'temperature',
  'top_p',
  'top_k',
  'thinking_budget',
] as const;

const FORBIDDEN_PARAM_SET: ReadonlySet<string> = new Set(FORBIDDEN_GEMINI4_PARAMS);

export const DEPRECATED_MODELS: ReadonlySet<string> = new Set([
  'gemini-4-argon',
  'gemini-2.5-pro',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-pro',
  'gemini-1.5-flash',
]);

const DEPRECATED_MODEL_PREFIXES = ['gemini-2.5-', 'gemini-2.0-', 'gemini-1.5-'] as const;

export type GeminiEndpointPath = '/v1/interactions' | '/v1beta/decisions';

export interface GeminiClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ResolvedGeminiConfig {
  apiKey: string;
  baseUrl: string;
  timeoutMs: number;
}

export class MissingApiKeyError extends Error {
  readonly code = 'MISSING_GEMINI_API_KEY';

  constructor(
    message = 'GEMINI_API_KEY is not set. Set GEMINI_API_KEY in your environment to run optional `ai` commands (core rendering and validation remain 100% offline).'
  ) {
    super(message);
    this.name = 'MissingApiKeyError';
  }
}

export class GeminiApiError extends Error {
  readonly status: number;
  readonly endpoint: string;

  constructor(endpoint: string, status: number, detail: string) {
    super(`Gemini API request to ${endpoint} failed with HTTP ${status}: ${detail}`);
    this.name = 'GeminiApiError';
    this.status = status;
    this.endpoint = endpoint;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively rejects deprecated generation fields anywhere inside a Gemini 4 payload.
 */
export function assertNoForbiddenParams(payload: Record<string, unknown>): void {
  const seen = new WeakSet<object>();

  function walk(node: unknown, currentPath: string): void {
    if (typeof node !== 'object' || node === null) return;
    if (seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        walk(node[i], `${currentPath}[${i}]`);
      }
      return;
    }

    for (const key of Object.keys(node)) {
      const nextPath = currentPath ? `${currentPath}.${key}` : key;
      if (FORBIDDEN_PARAM_SET.has(key)) {
        throw new Error(
          `Forbidden deprecated parameter "${nextPath}" is not supported by Gemini 4 / Interactions API. Use generation_config.thinking_level instead.`
        );
      }
      walk((node as Record<string, unknown>)[key], nextPath);
    }
  }

  walk(payload, '');
}

/**
 * Rejects empty or deprecated model identifiers before issuing a network call.
 */
export function assertSupportedModel(model: string): void {
  const trimmed = model.trim();
  if (!trimmed) {
    throw new Error('Model name must be a non-empty string.');
  }
  const normalized = trimmed.toLowerCase();
  if (
    DEPRECATED_MODELS.has(normalized) ||
    DEPRECATED_MODEL_PREFIXES.some((prefix) => normalized.startsWith(prefix))
  ) {
    throw new Error(
      `Model "${model}" is deprecated or shut down. Use "gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon", or "gemini-decision-2" instead.`
    );
  }
}

/**
 * Removes literal and URL-encoded occurrences of the API key from logs and errors.
 */
export function redactApiKey(text: string, apiKey: string): string {
  if (!apiKey) return text;
  let result = text.split(apiKey).join('[REDACTED]');
  const encoded = encodeURIComponent(apiKey);
  if (encoded && encoded !== apiKey) {
    result = result.split(encoded).join('[REDACTED]');
  }
  return result;
}

function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_GEMINI_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid PELE_GEMINI_API_BASE URL: "${trimmed}"`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`PELE_GEMINI_API_BASE must use http or https protocol (got "${parsed.protocol}").`);
  }
  return trimmed.replace(/\/+$/, '');
}

export function resolveGeminiConfig(opts: GeminiClientOptions = {}): ResolvedGeminiConfig {
  const rawKey = opts.apiKey !== undefined ? opts.apiKey : (process.env.GEMINI_API_KEY ?? '');
  const apiKey = rawKey.trim();
  if (!apiKey) {
    throw new MissingApiKeyError();
  }

  const rawBase =
    opts.baseUrl !== undefined
      ? opts.baseUrl
      : (process.env.PELE_GEMINI_API_BASE ?? DEFAULT_GEMINI_BASE_URL);
  const baseUrl = normalizeBaseUrl(rawBase);

  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`Invalid timeoutMs: ${String(timeoutMs)}`);
  }

  return { apiKey, baseUrl, timeoutMs };
}

const PROXY_ENV_HINT =
  " (Hint: HTTP(S)/ALL_PROXY is set; invoke via 'pele-diagrams ai ...' or set NODE_USE_ENV_PROXY=1 when running node directly.)";

function getProxyHint(): string {
  const hasProxy = Boolean(
    process.env.HTTPS_PROXY ||
      process.env.HTTP_PROXY ||
      process.env.https_proxy ||
      process.env.http_proxy ||
      process.env.ALL_PROXY ||
      process.env.all_proxy
  );
  if (!hasProxy || process.env.NODE_USE_ENV_PROXY) {
    return '';
  }
  return PROXY_ENV_HINT;
}

export async function geminiPostJson<TResponse>(
  endpointPath: GeminiEndpointPath,
  body: Record<string, unknown>,
  opts: GeminiClientOptions = {}
): Promise<TResponse> {
  const { apiKey, baseUrl, timeoutMs } = resolveGeminiConfig(opts);

  if (typeof body.model === 'string') {
    assertSupportedModel(body.model);
  }
  assertNoForbiddenParams(body);

  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Node.js 20+ global fetch is required for optional AI commands.');
  }

  const url = `${baseUrl}${endpointPath}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Api-Revision': GEMINI_API_REVISION,
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const rawText = await response.text();
    if (!response.ok) {
      const safeDetail = redactApiKey(rawText.slice(0, 1000) || response.statusText, apiKey);
      throw new GeminiApiError(endpointPath, response.status, safeDetail);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const safeSnippet = redactApiKey(rawText.slice(0, 300), apiKey);
      throw new Error(`Invalid JSON response from ${endpointPath}: ${safeSnippet}`);
    }
    return parsed as TResponse;
  } catch (err) {
    if (err instanceof GeminiApiError || err instanceof MissingApiKeyError) {
      throw err;
    }
    const proxyHint = getProxyHint();
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        redactApiKey(
          `Gemini API request to ${endpointPath} timed out after ${timeoutMs}ms.${proxyHint}`,
          apiKey
        )
      );
    }
    const rawMessage = err instanceof Error ? err.message : String(err);
    throw new Error(redactApiKey(`${rawMessage}${proxyHint}`, apiKey));
  } finally {
    clearTimeout(timer);
  }
}
