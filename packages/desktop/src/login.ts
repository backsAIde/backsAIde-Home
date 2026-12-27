import { mkdirSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { App } from 'electron';

/** Starting at the sign-in: whether it is on, and switching it. */
export interface Login {
  get: () => boolean;
  set: (on: boolean) => void;
}

/** What a desktop of Linux reads at the sign-in. */
export const entry = (name: string, command: string, args: readonly string[]): string => {
  // The rules of these files: inside quotes these four are escaped, and a percent sign is written twice.
  const quote = (s: string): string => `"${s.replace(/[\\"\`$]/g, '\\$&').replaceAll('%', '%%')}"`;
  return `[Desktop Entry]\nType=Application\nName=${name}\nExec=${[command, ...args].map(quote).join(' ')}\nX-GNOME-Autostart-enabled=true\n`;
};

export function atLogin(app: App, name: string, args: string[], own: boolean): Login {
  if (process.platform === 'linux') {
    const file = join(process.env.XDG_CONFIG_HOME ?? join(app.getPath('home'), '.config'), 'autostart', own ? 'backsaide-home-test.desktop' : 'backsaide-home.desktop');
    return {
      get: () => existsSync(file),
      set: (on) => {
        if (!on) return rmSync(file, { force: true });
        mkdirSync(dirname(file), { recursive: true });
        // An AppImage is unpacked somewhere else each time; its own file is the one to start.
        writeFileSync(file, entry(name, process.env.APPIMAGE ?? process.execPath, args.map((a) => a.replace(/^"|"$/g, ''))));
      },
    };
  }
  if (process.platform === 'darwin') return { get: () => app.getLoginItemSettings().openAtLogin, set: (on) => app.setLoginItemSettings({ openAtLogin: on }) };
  return {
    // Asked by its name: `openAtLogin` only knows entries under the name of the shortcut.
    get: () => app.getLoginItemSettings({ args }).launchItems.some((i) => i.name === name && i.enabled),
    set: (on) => app.setLoginItemSettings({ openAtLogin: on, args, name }),
  };
}
