export interface MergeRequestContent { title: string; description: string }
export type AuthState = 'authenticated' | 'unauthenticated' | 'unknown';
export interface ProviderStatus {
  id: string; name: string; available: boolean; authentication: AuthState;
  extension: 'visible-active' | 'visible-inactive' | 'absent-or-disabled';
  installed: boolean; version?: string; reason?: string;
  models?: { id: string; name: string }[];
}
export interface GenerationRequest { context: string; model?: string; signal: AbortSignal; timeoutMs: number }
export interface AiProvider {
  readonly id: string;
  discover(signal?: AbortSignal): Promise<ProviderStatus>;
  generate(request: GenerationRequest): Promise<MergeRequestContent>;
}
export const contentSchema = {
  type: 'object', additionalProperties: false, required: ['title', 'description'],
  properties: { title: { type: 'string', minLength: 1, maxLength: 255 }, description: { type: 'string', maxLength: 100000 } },
} as const;
export function validateContent(value: unknown): MergeRequestContent {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The provider did not return a title and description object.');
  const object = value as Record<string, unknown>;
  if (Object.keys(object).some(key => key !== 'title' && key !== 'description') || typeof object.title !== 'string' || typeof object.description !== 'string' || !object.title.trim() || object.title.length > 255 || /[\r\n\0]/.test(object.title) || object.description.length > 100000 || object.description.includes('\0')) {
    throw new Error('The generated title or description is invalid. Edit manually or regenerate.');
  }
  return { title: object.title.trim(), description: object.description };
}
export function parseContent(raw: string): MergeRequestContent {
  if (raw.length > 110000) throw new Error('The provider response exceeded the content limit.');
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new Error('The provider did not return valid JSON. Edit manually or regenerate.'); }
  return validateContent(value);
}
