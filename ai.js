import Anthropic from '@anthropic-ai/sdk';
import { SCHEMA, SYSTEM, buildPrompt } from './public/shared.js';

export const MODEL = 'claude-opus-5-6';

/** Asks Claude to turn the saved content into a card. */
export async function askClaude({ url, meta, text, image }, { client = new Anthropic({ timeout: 60_000, maxRetries: 1 }), signal } = {}) {
  const content = [];
  if (image) content.push({ type: 'image', source: { type: 'base64', media_type: image.type, data: image.data } });
  content.push({ type: 'text', text: buildPrompt({ url, meta, text, hasImage: Boolean(image) }) });
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // If the model declines, the API retries on a suitable model in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content }],
  }, { signal });
  if (res.stop_reason !== 'end_turn') throw new Error(`no usable answer: ${res.stop_reason}`);
  return JSON.parse(res.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}
