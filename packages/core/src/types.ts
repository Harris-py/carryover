import { z } from 'zod';

export const NormalizedMessage = z.object({
  remoteId: z.string(),
  parentId: z.string().nullish(),
  branch: z.string().default('main'),
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  text: z.string(),
  thinking: z.string().nullish(),
  tools: z.array(z.unknown()).nullish(),
  createdAt: z.string().nullish(),
});
export type NormalizedMessage = z.infer<typeof NormalizedMessage>;

export const NormalizedConversation = z.object({
  source: z.object({ kind: z.string(), account: z.string(), label: z.string().nullish() }),
  remoteId: z.string(),
  title: z.string(),
  url: z.string().nullish(),
  project: z.string().nullish(),
  createdAt: z.string().nullish(),
  updatedAt: z.string().nullish(),
  incomplete: z.boolean().default(false),
  messages: z.array(NormalizedMessage),
});
export type NormalizedConversation = z.infer<typeof NormalizedConversation>;
