/**
 * BYOK (Bring Your Own Key) LLM Client (Issue #244).
 * Stores the user's API key strictly in localStorage (never synced to Firestore)
 * and calls Gemini or OpenAI REST APIs directly from the browser.
 * Strictly English code, comments, and identifiers (Rule 1).
 * Strictly TypeScript strict typed without any (Rule 2).
 */

import { getSafeStorage } from '../utils/matchHistoryStorage';

export type ByokLlmProvider = 'gemini' | 'openai';

export interface ByokLlmConfig {
  provider: ByokLlmProvider;
  apiKey: string;
  model: string;
}

export const BYOK_LLM_STORAGE_KEY = 'joseki_tree_byok_llm_config_v1';

export const DEFAULT_MODELS: Record<ByokLlmProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
};

export function loadByokLlmConfig(): ByokLlmConfig {
  try {
    const raw = getSafeStorage().getItem(BYOK_LLM_STORAGE_KEY);
    if (!raw) {
      return { provider: 'gemini', apiKey: '', model: DEFAULT_MODELS.gemini };
    }
    const parsed = JSON.parse(raw) as Partial<ByokLlmConfig>;
    const provider: ByokLlmProvider =
      parsed.provider === 'openai' ? 'openai' : 'gemini';
    const apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
    const model =
      typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : DEFAULT_MODELS[provider];
    return { provider, apiKey, model };
  } catch {
    return { provider: 'gemini', apiKey: '', model: DEFAULT_MODELS.gemini };
  }
}

export function saveByokLlmConfig(config: ByokLlmConfig): void {
  try {
    getSafeStorage().setItem(BYOK_LLM_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function clearByokLlmConfig(): void {
  try {
    getSafeStorage().removeItem(BYOK_LLM_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function isByokLlmConfigured(): boolean {
  return loadByokLlmConfig().apiKey.trim().length > 0;
}

export interface ByokLlmRequest {
  systemPrompt: string;
  userPrompt: string;
  imageBase64?: string;
  imageMimeType?: string;
  jsonMode?: boolean;
}

export async function callByokLlm(req: ByokLlmRequest): Promise<string> {
  const cfg = loadByokLlmConfig();
  const apiKey = cfg.apiKey.trim();
  if (!apiKey) {
    throw new Error('BYOK API key is not configured');
  }

  if (cfg.provider === 'openai') {
    const userContent: Array<Record<string, unknown>> = [
      { type: 'text', text: req.userPrompt },
    ];
    if (req.imageBase64) {
      const mime = req.imageMimeType ?? 'image/png';
      userContent.push({
        type: 'image_url',
        image_url: { url: `data:${mime};base64,${req.imageBase64}` },
      });
    }
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || DEFAULT_MODELS.openai,
        messages: [
          { role: 'system', content: req.systemPrompt },
          { role: 'user', content: userContent },
        ],
        ...(req.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        temperature: 0.1,
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI API error (${res.status})`);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content ?? '';
  }

  // Gemini REST API
  const parts: Array<Record<string, unknown>> = [{ text: req.userPrompt }];
  if (req.imageBase64) {
    parts.push({
      inline_data: {
        mime_type: req.imageMimeType ?? 'image/png',
        data: req.imageBase64,
      },
    });
  }
  const model = encodeURIComponent(cfg.model || DEFAULT_MODELS.gemini);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: req.systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        ...(req.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Gemini API error (${res.status})`);
  }
  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  return data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
}
