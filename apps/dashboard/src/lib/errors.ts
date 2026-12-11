import { RequestError } from '@/api';

/** The API's message for people, or the fallback. Validation messages arrive as "field.path: message". */
export function errorText(err: unknown, fallback: string): string {
  return err instanceof RequestError ? err.message.replace(/^[\w.]+: /, '') : fallback;
}
