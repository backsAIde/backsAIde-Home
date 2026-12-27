import type { Api, ApiName } from '@backsaide/service';
import type { Bridge, Desk, DeskName, HomeEvents, Reply } from '@backsaide/desktop';

declare global {
  interface Window {
    home: Bridge;
  }
}

export class CallError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

function open<T>(r: Reply<T>): T {
  if (r.ok) return r.value;
  throw new CallError(r.code, r.message);
}

/** The service in the main process. The page holds no secret and no path that it did not get shown. */
export const call = async <K extends ApiName>(name: K, ...args: Parameters<Api[K]>): Promise<Awaited<ReturnType<Api[K]>>> => open(await window.home.call(name, ...args));
export const desk = async <K extends DeskName>(name: K, ...args: Parameters<Desk[K]>): Promise<Awaited<ReturnType<Desk[K]>>> => open(await window.home.desk(name, ...args));
export const on = <K extends keyof HomeEvents>(event: K, fn: (data: HomeEvents[K]) => void): void => window.home.on(event, fn);

export const errorText = (e: unknown): string => (e instanceof CallError ? e.message : 'Das hat nicht geklappt.');

/** Address of a picture or recording of the vault for the page. */
export const fileUrl = (path: string): string => `home-datei://tresor/${path.split('/').map(encodeURIComponent).join('/')}`;
