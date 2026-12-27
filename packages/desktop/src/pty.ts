import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { IPty } from 'node-pty';
import type { Pty, SpawnPty } from '@backsaide/service';

type NodePty = typeof import('node-pty');
interface Inside {
  _agent?: { _getConsoleProcessList?: () => Promise<number[]> };
}

let loaded: NodePty | null = null;

/** Terminals made by node-pty. It lies beside the bundle, because its native part cannot be bundled. */
export const terminals =
  (from: string): SpawnPty =>
  (w): Pty => {
    loaded ??= createRequire(import.meta.url)(from) as NodePty;
    const p: IPty = loaded.spawn(w.file, w.args, { name: 'xterm-256color', cols: w.cols, rows: w.rows, cwd: w.cwd, env: w.env });
    // To end a terminal node-pty starts its own program file a second time as Node. Here that would be this program again.
    const agent = (p as unknown as Inside)._agent;
    if (agent) agent._getConsoleProcessList = () => Promise.resolve([p.pid]);
    let gone = false;
    p.onExit(() => (gone = true));
    return {
      onData: (fn) => void p.onData(fn),
      onExit: (fn) => void p.onExit((e) => fn(e.exitCode)),
      write: (d) => {
        if (!gone) p.write(d);
      },
      resize: (c, r) => {
        if (gone) return;
        try {
          p.resize(c, r);
        } catch {
          // Ended in this very moment.
        }
      },
      kill: () => {
        if (gone) return;
        const end = (): void => {
          try {
            p.kill();
          } catch {
            // Already ended.
          }
        };
        // What the agent has started ends with it.
        if (process.platform === 'win32') execFile(join(process.env.SystemRoot ?? 'C:/Windows', 'System32', 'taskkill.exe'), ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, end);
        else end();
      },
    };
  };
