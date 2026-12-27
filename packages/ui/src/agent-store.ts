import type { AgentsState, ClaudeFiles, Place, ProgramState, TabView } from '@backsaide/service';
import { call, on } from './bridge.js';
import { store } from './store.js';

/** The terminals on the screen. They register here, so that everything else works without a screen. */
export const screens: { data: (id: string, data: string) => void; forget: (id: string) => void; say: (id: string, text: string) => void } = { data: () => undefined, forget: () => undefined, say: () => undefined };

export type AgentPage = 'sitzungen' | 'aufgaben' | 'heute' | 'skills';

/** What the window knows about agents. The keys stay in the service; nothing of them ever comes here. */
class AgentStore {
  s: AgentsState | null = null;
  programs: ProgramState[] | null = null;
  files: ClaudeFiles | null = null;
  page: AgentPage = 'sitzungen';
  /** Conversations on the screen: one, or two beside each other. */
  tab = '';
  beside = '';
  job = '';
  /** The approval whose details are open. */
  look = '';
  private timer = 0;

  start(): void {
    on('agents', () => {
      // Many changes in a row are one for the eye.
      this.timer ||= window.setTimeout(() => {
        this.timer = 0;
        store.run(() => this.refresh());
      }, 60);
    });
    on('term', (d) => screens.data(d.id, d.data));
  }

  async refresh(): Promise<void> {
    if (!store.home || store.home.locked) return;
    const s = await call('agents');
    if (store.home.locked) return;
    this.s = s;
    const there = (id: string): boolean => s.tabs.some((t) => t.id === id);
    if (!there(this.tab)) this.tab = s.tabs.find((t) => t.id !== this.beside)?.id ?? '';
    if (!there(this.beside) || this.beside === this.tab) this.beside = '';
    if (!s.approvals.some((a) => a.id === this.look)) this.look = '';
    store.bump();
  }

  /** Locked: nothing of it stays on the screen. */
  forget(): void {
    for (const t of this.s?.tabs ?? []) screens.forget(t.id);
    this.s = null;
    this.programs = null;
    this.files = null;
    this.look = '';
  }

  async know(): Promise<void> {
    await this.refresh();
    if (!this.programs) await this.look4programs();
  }

  /** Looks which programs are on this computer. Takes a moment, so it is asked only when needed. */
  async look4programs(): Promise<void> {
    this.programs = await call('agentPrograms');
    store.bump();
  }

  async readFiles(): Promise<void> {
    this.files = await call('agentFiles');
    store.bump();
  }

  get current(): TabView | null {
    return this.s?.tabs.find((t) => t.id === this.tab) ?? null;
  }

  show(page: AgentPage): void {
    this.page = page;
    this.job = '';
    store.bump();
  }

  /** Brings a conversation to the front. */
  go(id: string): void {
    this.page = 'sitzungen';
    if (id === this.beside) this.beside = '';
    this.tab = id;
    store.bump();
  }

  async open(agent: string, place: Place = { at: 'agenten' }, sub = '', what = ''): Promise<void> {
    const id = await call('agentStart', { agent, place, sub, call: what });
    await this.refresh();
    this.go(id);
  }

  async resume(id: string): Promise<void> {
    screens.forget(id);
    const now = await call('tabResume', id);
    await this.refresh();
    this.go(now);
  }

  async close(t: TabView): Promise<void> {
    if (await call('agentWorking', t.id)) {
      const yes = await store.ask({ title: `„${t.title}“ schließen?`, text: 'Der Agent ist noch bei der Arbeit. Beim Schließen hört er sofort auf.', ok: 'Schließen', cancel: 'Weiter laufen lassen' });
      if (yes === null) return;
    }
    await call('tabClose', t.id);
    screens.forget(t.id);
  }

  /** The conversation at the front, when Claude can take a sentence in it right now. */
  private get free(): TabView | null {
    const t = this.current;
    return t && t.agent === 'claude' && !t.job && (t.state === 'läuft' || t.state === 'arbeitet') ? t : null;
  }

  /** Says something to Claude, as the person would. Without a conversation that can take it, one is opened first. */
  async tell(text: string): Promise<void> {
    const t = this.free;
    if (t) {
      this.go(t.id);
      return void (await call('tabSay', t.id, text));
    }
    await this.open('claude');
    store.say('Ein neues Gespräch ist offen. Sobald Claude bereit ist, klick bitte noch einmal.');
  }

  /** A skill or command: into the conversation at the front, or into a new one. */
  async run(name: string): Promise<void> {
    if (this.free) return this.tell(`/${name}`);
    await call('agentSent', `/${name}`);
    await this.open('claude', { at: 'agenten' }, '', name);
  }

  get running(): number {
    return this.s?.tabs.filter((t) => t.busy).length ?? 0;
  }
  get waiting(): number {
    return this.s?.waiting ?? 0;
  }
}

export const agents = new AgentStore();
