/** Errors the person may see. The message is German and complete, the code is for the program. */
export type HomeErrorCode =
  | 'invalid_path' | 'not_found' | 'exists' | 'conflict' | 'not_text' | 'too_large' | 'invalid_input' | 'locked' | 'wrong_password' | 'backup_target' | 'backup_key' | 'backup_damaged' | 'busy' | 'no_vault'
  | 'refused' | 'offline'
  | 'mail_login' | 'mail_offline' | 'mail_tls' | 'mail_server';

export class HomeError extends Error {
  constructor(
    readonly code: HomeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'HomeError';
  }
}

export const errnoOf = (e: unknown): string => (e instanceof Error && 'code' in e && typeof e.code === 'string' ? e.code : '');
