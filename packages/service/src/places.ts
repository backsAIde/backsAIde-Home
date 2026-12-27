import { execFile } from 'node:child_process';
import { join, parse } from 'node:path';

/** What the system tells about its drives. Nothing on them is opened. */
export interface Drives {
  drives: { letter: string; type: number; name: string | null; free: number | null; unc: string | null; disk: number | null; bus: string | null }[];
  net: { local: string; remote: string; ok: boolean }[];
}
export type PlaceKind = 'netz' | 'extern' | 'platte';
export interface BackupPlace {
  path: string;
  name: string;
  kind: PlaceKind;
  free: number | null;
}

const NEEDED = 1024 ** 3;
const letterOf = (path: string): string => (/^[a-z]:/i.test(path) ? path.slice(0, 2).toUpperCase() : '');
/** Server and share of a network path, '' for any other. */
export const shareOf = (path: string): string => (/^\\\\([^\\]+)\\([^\\]+)/.exec(path)?.[0] ?? '').toLowerCase();

/** Whether two paths end up on one device. Unknown counts as no: a warning that is wrong would soon be ignored. */
export function sameDevice(d: Drives, a: string, b: string): boolean {
  const far = (p: string): string => shareOf(p) || shareOf(d.drives.find((x) => x.letter === letterOf(p))?.unc ?? d.net.find((x) => x.local === letterOf(p))?.remote ?? '');
  const [x, y] = [far(a), far(b)];
  if (x || y) return x === y;
  if (letterOf(a) && letterOf(a) === letterOf(b)) return true;
  const disk = (p: string): number | null => d.drives.find((v) => v.letter === letterOf(p))?.disk ?? null;
  const [m, n] = [disk(a), disk(b)];
  return m !== null && m === n;
}

/** Fit places, the best first: the network, then what can be unplugged, then another built-in disk. */
export function fitPlaces(d: Drives, notes: readonly string[], system = 'C:'): BackupPlace[] {
  const order: PlaceKind[] = ['netz', 'extern', 'platte'];
  const meant = (p: BackupPlace): number => (/sicher|backup/i.test(p.name) ? 0 : 1);
  const out: BackupPlace[] = [];
  for (const v of d.drives) {
    if (v.type !== 2 && v.type !== 3) continue;
    const path = v.letter + '\\';
    if (v.letter === system.toUpperCase() || v.free === null || v.free < NEEDED || notes.some((n) => sameDevice(d, n, path))) continue;
    out.push({ path, name: (v.name?.trim() || (v.type === 2 ? 'Stick' : 'Laufwerk')) + ' (' + v.letter + ')', kind: v.type === 2 || v.bus === 'USB' ? 'extern' : 'platte', free: v.free });
  }
  for (const n of d.net) {
    if (!n.ok || !shareOf(n.remote) || notes.some((x) => sameDevice(d, x, n.remote))) continue;
    if (out.some((p) => p.path.toLowerCase() === n.remote.toLowerCase())) continue;
    const free = d.drives.find((v) => v.letter === n.local)?.free ?? null;
    if (free !== null && free < NEEDED) continue;
    out.push({ path: n.remote, name: n.remote.replace(/^\\\\/, '').replaceAll('\\', ', '), kind: 'netz', free });
  }
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || meant(a) - meant(b) || (b.free ?? 0) - (a.free ?? 0));
}

/** An address somebody typed, as Windows writes it. Only a server gives just the server, anything else null. */
export function networkPath(typed: string): { host: string; path: string; share: boolean } | null {
  const parts = typed.trim().replace(/^(?:smb|file):/i, '').replaceAll('/', '\\').split('\\').filter(Boolean);
  const host = parts[0] ?? '';
  if (!/^[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?$/i.test(host) || parts.slice(1).some((p) => /[<>:"|?*]/.test(p) || /^\.+$/.test(p)) || parts.length > 20) return null;
  return { host, path: '\\\\' + parts.join('\\'), share: parts.length > 1 };
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []);

export function readDrives(json: string): Drives {
  const j = JSON.parse(json) as Record<string, unknown>;
  return {
    drives: list(j.drives).flatMap((v) => (/^[A-Z]:$/.test(String(v.letter)) ? [{ letter: String(v.letter), type: num(v.type) ?? 0, name: str(v.name), free: num(v.free), unc: str(v.unc), disk: num(v.disk), bus: num(v.bus) === 7 ? 'USB' : null }] : [])),
    net: list(j.net).map((v) => ({ local: str(v.local) ?? '', remote: str(v.remote) ?? '', ok: num(v.status) === 0 })),
  };
}

// Straight from WMI: the ready-made commands for disks take many seconds to load.
const ASK = [
  "$ErrorActionPreference='SilentlyContinue'",
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  "$s='root/Microsoft/Windows/Storage'",
  '$disk=@{};$bus=@{}',
  'Get-CimInstance -Namespace $s -ClassName MSFT_Partition|?{[int]$_.DriveLetter}|%{$disk["$([char]$_.DriveLetter):"]=[int]$_.DiskNumber}',
  'Get-CimInstance -Namespace $s -ClassName MSFT_Disk|%{$bus["$($_.Number)"]=[int]$_.BusType}',
  "$l=@(Get-CimInstance Win32_LogicalDisk|%{$n=$disk[$_.DeviceID];@{letter=$_.DeviceID;type=[int]$_.DriveType;name=$_.VolumeName;free=$_.FreeSpace;unc=$_.ProviderName;disk=$n;bus=$(if($n -ne $null){$bus[\"$n\"]})}})",
  "$m=@(Get-CimInstance -Namespace root/Microsoft/Windows/SMB -ClassName MSFT_SmbMapping|%{@{local=\"$($_.LocalPath)\";remote=\"$($_.RemotePath)\";status=[int]$_.Status}})",
  '@{drives=$l;net=$m}|ConvertTo-Json -Depth 4 -Compress',
].join(';');

/** Asks Windows for its drives. Other systems have no answer yet: then the person chooses. */
export function askDrives(): Promise<Drives | null> {
  if (process.platform !== 'win32') return Promise.resolve(null);
  const tool = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((done) =>
    execFile(tool, ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ASK, 'utf16le').toString('base64')], { timeout: 25_000, windowsHide: true, maxBuffer: 1_000_000 }, (e, out) => {
      try {
        done(e ? null : readDrives(out));
      } catch {
        done(null);
      }
    }),
  );
}

export const systemDrive = (): string => parse(process.env.SystemRoot ?? 'C:\\Windows').root.slice(0, 2);
