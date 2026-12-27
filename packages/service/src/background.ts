import { rm } from 'node:fs/promises';
import type { Vault } from './vault.js';

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/**
 * Something learned about the open vault beside the work: what pictures say, what notes are about. It is kept in the
 * folder of the program, never in the vault. One vault at a time; it can rest, and go for good.
 */
export abstract class Background {
  protected vault: Vault | null = null;
  private cut = new AbortController();
  private working: Promise<void> | null = null;
  private resting = false;
  /** Asked for during a run: it may be past looking already, and only writing down what it learned. */
  private again = false;
  private turn: Promise<void> = Promise.resolve();

  constructor(protected readonly dir: string) {}

  /** Reads what is known of this vault. False: there is nothing to do it with. */
  protected abstract recall(id: string): Promise<boolean>;
  /** Learns until nothing is new or the signal comes, and writes it down. */
  protected abstract work(vault: Vault, signal: AbortSignal): Promise<void>;
  /** Lets go of all that belongs to the vault. */
  protected abstract forget(): void | Promise<void>;

  /** One after the other, in the order asked for: the last wish is the one that holds. */
  private next(fn: () => Promise<void>): Promise<void> {
    // From now on nothing is told about the vault that was open; what was learned of it is still written down.
    this.vault = null;
    this.cut.abort();
    const mine = this.turn.then(fn);
    this.turn = mine.catch(() => undefined);
    return mine;
  }
  private async halt(): Promise<void> {
    this.cut.abort();
    await this.working;
  }
  private async leave(): Promise<void> {
    await this.halt();
    this.vault = null;
    await this.forget();
  }

  /** Takes over a vault and begins. */
  open(id: string, vault: Vault): Promise<void> {
    return this.next(async () => {
      await this.leave();
      if (!(await this.recall(id))) return;
      this.vault = vault;
      this.look();
    });
  }

  /** Files came, changed or went. */
  look(): void {
    if (!this.vault || this.resting) return;
    if (this.working) {
      this.again = true;
      return;
    }
    this.cut = new AbortController();
    this.working = this.work(this.vault, this.cut.signal)
      .catch((e: unknown) => console.error(e))
      .finally(() => {
        this.working = null;
        if (this.again) {
          this.again = false;
          this.look();
        }
      });
  }

  /** On battery or locked nothing is learned. */
  async rest(on: boolean): Promise<void> {
    this.resting = on;
    if (on) await this.halt();
    else this.look();
  }
  close(): Promise<void> {
    return this.next(() => this.leave());
  }
  /** Switched off: nothing of what was learned is kept. */
  drop(): Promise<void> {
    return this.next(async () => {
      await this.leave();
      await rm(this.dir, { recursive: true, force: true });
    });
  }
}
