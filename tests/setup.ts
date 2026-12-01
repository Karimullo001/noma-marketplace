import { beforeAll, vi } from "vitest";

const PRODUCTION_SUPABASE_HOST = "yanwcmsmdwrfunxzvhwi.supabase.co";

beforeAll(() => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  if (url.includes(PRODUCTION_SUPABASE_HOST) && process.env.ALLOW_PROD_URL_IN_UNIT_TEST !== "true") {
    throw new Error(
      `SAFETY GUARD: Tests must NEVER run against production Supabase (${PRODUCTION_SUPABASE_HOST}). Use staging or mocks.`
    );
  }
});

export function mockTelegramFetch() {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, result: { message_id: 1 } }),
  }));
}

export function mockOpenAIFetch(content = '{"items":[]}') {
  return vi.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 100, completion_tokens: 50 },
    }),
  }));
}
