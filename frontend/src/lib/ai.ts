import type { Settings } from './api';

export type ProviderId = 'gemini' | 'openai' | 'perplexity' | 'openrouter' | 'custom';

export const PROVIDERS: {
  id: ProviderId;
  name: string;
  hint: string;
  models: string[];
  baseUrl?: string;
  grounded: boolean;
}[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    hint: 'Gọi trực tiếp từ trình duyệt được, có grounding tìm kiếm nếu model hỗ trợ.',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-1.5-pro'],
    grounded: true,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    hint: 'Cần key còn hạn. Trình duyệt có thể bị chặn CORS tuỳ cấu hình key.',
    models: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini'],
    baseUrl: 'https://api.openai.com/v1',
    grounded: false,
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    hint: 'sonar-deep-research tự đi tìm nguồn web — mạnh nhất cho phần tra cứu.',
    models: ['sonar-deep-research', 'sonar-pro', 'sonar'],
    baseUrl: 'https://api.perplexity.ai',
    grounded: true,
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    hint: 'Một key dùng được nhiều model (Claude, Qwen, Llama...).',
    models: ['anthropic/claude-sonnet-4', 'google/gemini-2.5-pro', 'openai/gpt-4.1', 'qwen/qwen3-max', 'deepseek/deepseek-chat'],
    baseUrl: 'https://openrouter.ai/api/v1',
    grounded: false,
  },
  {
    id: 'custom',
    name: 'Khác (OpenAI-compatible)',
    hint: 'Điền base URL của endpoint /v1 (ví dụ gateway nội bộ của bạn).',
    models: [''],
    grounded: false,
  },
];

export type AiCall = { system: string; prompt: string; maxTokens?: number; web?: boolean };

export async function callProvider(settings: Settings, call: AiCall): Promise<string> {
  if (!settings.api_key) throw new Error('Chưa nhập API key trong phần Cài đặt.');
  const cfg = PROVIDERS.find((p) => p.id === settings.provider) ?? PROVIDERS[0];

  if (settings.provider === 'gemini') {
    const model = settings.model || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.api_key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: call.system }] },
        contents: [{ role: 'user', parts: [{ text: call.prompt }] }],
        ...(call.web ? { tools: [{ google_search: {} }] } : {}),
        generationConfig: { temperature: 0.2, maxOutputTokens: call.maxTokens ?? 2400 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 220)}`);
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
    if (!text) throw new Error('Gemini trả về rỗng.');
    return text;
  }

  const base = (settings.base_url || cfg.baseUrl || '').replace(/\/$/, '');
  if (!base) throw new Error('Thiếu base URL cho provider này.');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${settings.api_key}`,
      'HTTP-Referer': window.location.origin,
      'X-Title': 'Dinh Gia Dat',
    },
    body: JSON.stringify({
      model: settings.model || cfg.models[0],
      temperature: 0.2,
      max_tokens: call.maxTokens ?? 2400,
      messages: [
        { role: 'system', content: call.system },
        { role: 'user', content: call.prompt },
      ],
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 0 || /failed to fetch/i.test(body)) throw new Error('Trình duyệt bị chặn CORS với provider này.');
    throw new Error(`${cfg.name} ${res.status}: ${body.slice(0, 240)}`);
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error(`${cfg.name} trả về rỗng.`);
  return typeof text === 'string' ? text : JSON.stringify(text);
}

export function extractJson<T>(raw: string): T | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  } catch {
    return null;
  }
}
