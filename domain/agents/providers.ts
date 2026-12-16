import type { CredentialProvider } from "../../shared/types.js";

/**
 * Endpoints the app itself knows how to call, per provider. Facts only, from
 * the provider documents collected in wiki/22: OpenRouter serves an
 * OpenAI-compatible API at /api/v1; Ollama Cloud at ollama.com/v1; OpenAI and
 * Google's OpenAI-compat layer at their documented bases. Providers without an
 * entry are not wired for chat/completions turns — a route on such a provider
 * needs an explicit baseUrl, and failing typed beats guessing an endpoint.
 */
export const CHAT_COMPLETIONS_BASE: Partial<
  Record<CredentialProvider, string>
> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  "ollama-cloud": "https://ollama.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
};

/**
 * Model listing per provider (agent-wiring plan, T9). The OpenAI-compatible
 * providers expose `GET {base}/models` with a bearer; Anthropic exposes its
 * own key-authenticated shape. Providers without an entry do not offer a
 * model list the app can fetch.
 */
export const MODELS_BASE: Partial<Record<CredentialProvider, string>> = {
  openai: "https://api.openai.com/v1",
  openrouter: "https://openrouter.ai/api/v1",
  "ollama-cloud": "https://ollama.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta/openai",
  anthropic: "https://api.anthropic.com/v1",
};

/** True when the provider offers `GET /v1/models` in a shape the app reads. */
export const providerOffersModels = (provider: CredentialProvider): boolean =>
  provider in MODELS_BASE || provider === "custom";
