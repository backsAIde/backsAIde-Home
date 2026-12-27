import type { BackupPlace, Api, ApiName, ImportReport, OutFile, UpdateState, VaultChange } from '@backsaide/service';

/** Origin of the window's own pages and of the files shown inside notes. */
export const APP_ORIGIN = 'home://app';
/** The hidden page that takes files of strangers apart; a different origin, so it shares nothing with the window. */
export const READER_ORIGIN = 'home://leser';
export const FILE_SCHEME = 'home-datei';

export type Reply<T> = { ok: true; value: T } | { ok: false; code: string; message: string };

/** What needs the system itself: its dialogs, its file manager, its browser. Null: the person cancelled. */
export interface Desk {
  /** The licences of everything the program is built from. */
  licences: () => Promise<true>;
  about: () => Promise<{ version: string; electron: string }>;
  /** Another language for the program; it starts anew with it. */
  language: (to: string) => Promise<true>;
  vaultOpen: () => Promise<true | null>;
  vaultRecent: (path: string) => Promise<true>;
  vaultCreate: (name: string) => Promise<true | null>;
  importFrom: (kind: 'ordner' | 'datei') => Promise<ImportReport | null>;
  pickFiles: (note: string) => Promise<string[] | null>;
  backupChoose: () => Promise<{ place: string; found: { encrypted: boolean } | null } | null>;
  /** Places that are fit for a backup, the best first. They are only looked up; nothing is written anywhere. */
  backupPlaces: () => Promise<BackupPlace[]>;
  /** One of them was chosen. */
  backupTake: (path: string) => Promise<{ place: string; found: { encrypted: boolean } | null }>;
  /** A typed address in the home network. `anmelden`: Windows asks for name and password now. `freigabe`: its shares are shown. */
  backupAddress: (typed: string) => Promise<{ place: string; found: { encrypted: boolean } | null } | 'anmelden' | 'freigabe'>;
  /** Whether the chosen place, or the one in use, lies on the device of the notes. */
  backupSame: () => Promise<boolean>;
  backupSetup: (encrypted: boolean) => Promise<{ recoveryKey: string | null }>;
  backupConnect: (key: string | null) => Promise<true>;
  reveal: (path: string) => Promise<true>;
  openFile: (path: string) => Promise<true>;
  openLink: (url: string) => Promise<true>;
  /** Files of the computer that go along with a mail. */
  mailPickFiles: () => Promise<OutFile[] | null>;
  mailSaveFile: (id: string, folder: string, uid: number, n: number) => Promise<true | null>;
  /** False: this kind of file could start something, so it can only be stored. */
  mailOpenFile: (id: string, folder: string, uid: number, n: number) => Promise<boolean>;
  /** Gives a program access to the notes. True: a key lies in the clipboard for the person to paste. The page never sees it. */
  agentConnect: (id: string) => Promise<boolean>;
  agentOther: (name: string) => Promise<true>;
  /** A folder in which an agent may work, chosen in the dialog of the system. */
  agentProject: () => Promise<string | null>;
  /** Puts the clipboard into a conversation. The page does not get to see it: a key may lie there. */
  paste: (tab: string, bracketed: boolean) => Promise<true>;
  copy: (text: string) => Promise<true>;
  /** Entries of the page for the menu of a right click. */
  menu: (id: number, items: { id: string; name: string }[]) => Promise<true>;
  /** Keys that open the small window from anywhere; '' for none. False: another program has them, nothing changed. */
  quickKeys: (keys: string) => Promise<boolean>;
  /** Whether the chosen keys work right now. */
  quickWorks: () => Promise<boolean>;
  /** Starts with Windows, beside the clock. Null only asks. */
  atLogin: (on: boolean | null) => Promise<boolean>;
  /** Shows the folder of the extension, to be loaded into the browser. */
  clipFolder: () => Promise<true>;
  /** What is known of a new version. Only `updateLook` asks GitHub. */
  updateState: () => Promise<UpdateState>;
  updateLook: () => Promise<UpdateState>;
  updateLoad: () => Promise<true>;
  updateStop: () => Promise<true>;
  /** Ends the program, installs what was loaded and starts again. */
  updateInstall: () => Promise<true>;
  /** Opens the page with the packages in the browser. */
  updatePage: () => Promise<true>;
  frame: (back: string, symbols: string) => Promise<true>;
  /** Everything is saved: the window may go. */
  closed: () => Promise<true>;
  /** Something could not be saved: the window stays and the person decides. */
  stay: () => Promise<true>;
}
export type DeskName = keyof Desk;

/** How the small window looks and where its text goes. */
export interface QuickLook {
  t: 'dark' | 'light';
  c: string;
  /** The person's own colour. */
  o: string;
  z: string;
  /** The module for spoken notes is there. */
  v: boolean;
}
/** All that the small window can do. */
export interface QuickBridge {
  save: (text: string, task: boolean) => Promise<Reply<unknown>>;
  /** What was said, as text. */
  speech: (sound: Uint8Array) => Promise<Reply<string>>;
  close: () => void;
  shown: (fn: (l: QuickLook) => void) => void;
  hidden: (fn: () => void) => void;
}

export type ReadKind = 'bild' | 'pdf' | 'seite';
/** All that the hidden page can do: take bytes, give text. */
export interface ReaderBridge {
  work: (fn: (bytes: Uint8Array, kind: ReadKind) => Promise<string>) => void;
}

export interface HomeEvents {
  vault: VaultChange;
  state: null;
  /** A click on a reminder: its note, or '' for the list of tasks. */
  open: string;
  /** Something around the agents changed: ask again. */
  agents: null;
  /** Something is known about a new version. */
  update: UpdateState;
  /** A module was fetched, removed, or more of it has arrived. */
  modules: null;
  /** Output of a terminal. */
  term: { id: string; data: string };
  /**
   * The window wants to close: save, then call `closed`. `ends`: the program ends with it. `atOnce`: an update waits,
   * so nothing is asked that is not about unsaved text.
   */
  closing: { ends: boolean; atOnce: boolean };
  /** Unread mails of each mailbox; also sent when something new came. */
  mail: Record<string, number>;
  /** A click on an e-mail address inside a mail. */
  mailto: string;
  /** Where the link under the mouse leads, '' for none. */
  target: string;
  /** A right click in the page: what is there? Answered with `menu`. */
  under: { x: number; y: number; id: number };
  /** A spoken note is wanted, from the menu beside the clock. */
  voice: null;
  /** One of the entries of that menu was chosen. */
  chosen: string;
  /** A shortcut pressed while a mail had the keyboard; its frame runs no scripts. */
  key: { key: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
}

export interface Bridge {
  call: <K extends ApiName>(name: K, ...args: unknown[]) => Promise<Reply<Awaited<ReturnType<Api[K]>>>>;
  desk: <K extends DeskName>(name: K, ...args: Parameters<Desk[K]>) => Promise<Reply<Awaited<ReturnType<Desk[K]>>>>;
  /** Where a dropped file lies on this computer. */
  pathOf: (file: File) => string;
  on: <K extends keyof HomeEvents>(event: K, fn: (data: HomeEvents[K]) => void) => void;
}
