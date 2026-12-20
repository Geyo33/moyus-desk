// One adapter for every OpenAI-compatible endpoint (presets and custom URL): POST /chat/completions.
// What each provider accepts (JSON mode, temperature, a models list) comes from its preset.
import { errorFromStatus, providerError } from './errors';
import type { Sender, SendReply } from './sender';
import type { CompleteRequest, LLMProvider } from './types';

export type CompatCaps = {
  /** schema: strict json_schema; object: JSON mode; none: the prompt alone asks for JSON. */
  json: 'schema' | 'object' | 'none';
  /** Whether `temperature` may be sent (some models refuse values below 1). */
  temperature: boolean;
  /** Whether GET /models works. */
  models: boolean;
};

export function createOpenAICompat(o: { providerId: string; model: string; caps: CompatCaps; send: Sender }): LLMProvider {
  const { providerId, model, caps, send } = o;

  async function call(method: 'GET' | 'POST', path: string, body?: object): Promise<unknown> {
    const reply: SendReply = await send({ providerId, method, path, body: body && JSON.stringify(body) });
    if (reply.status < 200 || reply.status > 299) throw errorFromStatus(reply.status, reply.body, reply.retryAfterSec);
    try {
      return JSON.parse(reply.body);
    } catch {
      throw providerError('invalid_reply');
    }
  }

  const provider: LLMProvider = {
    id: providerId,
    async complete(req: CompleteRequest) {
      const body: Record<string, unknown> = {
        model,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
      };
      if (caps.temperature && req.temperature !== undefined) body.temperature = req.temperature;
      if (req.jsonSchema && caps.json === 'schema') {
        body.response_format = { type: 'json_schema', json_schema: { name: 'grading', strict: true, schema: req.jsonSchema } };
      } else if (req.jsonSchema && caps.json === 'object') {
        body.response_format = { type: 'json_object' };
      }
      const text = contentOf(await call('POST', '/chat/completions', body));
      if (!text) throw providerError('invalid_reply');
      return text;
    },
  };
  if (caps.models) {
    provider.listModels = async () => {
      const data = (await call('GET', '/models')) as { data?: unknown };
      if (!Array.isArray(data?.data)) throw providerError('invalid_reply');
      const ids = data.data
        .map((m) => (m as { id?: unknown })?.id)
        .filter((id): id is string => typeof id === 'string' && id !== '')
        .map((id) => id.replace(/^models\//, ''))
        .filter(canGradeText);
      return [...new Set(ids)].sort();
    };
  }
  return provider;
}

// Name parts of models that can't grade text (embedding, speech, image, video, moderation…).
const NON_TEXT = ['embed', 'tts', 'audio', 'realtime', 'live', 'transcribe', 'whisper', 'image', 'dall', 'veo', 'sora', 'lyria', 'moderation', 'aqa', 'speech'];

/** A hint from the name only: false when a name part starts with a non-text word. Users can still type any model. */
export function canGradeText(id: string): boolean {
  return !id
    .toLowerCase()
    .split(/[-_/.:\s]+/)
    .some((part) => NON_TEXT.some((w) => part.startsWith(w)));
}

/** choices[0].message.content as text: a string, or text parts joined. Anything else gives ''. */
function contentOf(reply: unknown): string {
  const content = (reply as { choices?: { message?: { content?: unknown } }[] })?.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  }
  return '';
}
