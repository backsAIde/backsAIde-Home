import { join } from 'node:path';

/** Name of these notes in the settings of every program. */
export const SERVER = 'backsaide-home';
/** Variable through which an agent started here gets its key. It never stands in a file. */
export const KEY_ENV = 'BACKSAIDE_HOME_KEY';

/** The computer as far as programs are looked for on it. Tests bring their own. */
export interface Machine {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
}

export interface LaunchPlan {
  url: string;
  /** Files with the settings of this one conversation; they hold no secret of the person. */
  mcpFile: string;
  settingsFile: string;
  /** An agent of the person at Claude Code, '' for none. */
  sub: string;
  talk: string;
  resume: boolean;
  /** Works on a job: only the notes, no files and no commands. */
  job: boolean;
  /** Its own file tools write only below the folder it was started in. */
  fenced: boolean;
  /** First sentence, '' for none. Never free text of the person. */
  prompt: string;
}

export type Connect =
  | { kind: 'command'; add: (url: string, key: string) => string[]; remove: string[]; where: string }
  | { kind: 'json'; file: (m: Machine) => string; root: 'mcpServers' | 'servers'; entry: (url: string, key: string) => Record<string, unknown>; where: string }
  | { kind: 'toml'; file: (m: Machine) => string; where: string }
  | { kind: 'extension' };

export interface Program {
  id: string;
  name: string;
  maker: string;
  /** Command that starts it; null for programs with a window of their own. */
  command: string | null;
  /** Where it may lie when it is not in PATH, or what shows that it is there. */
  places: (m: Machine) => string[];
  winget: string | null;
  /** Page of the maker that says how to install it, for systems without winget. */
  page?: string;
  connect: Connect | null;
  /** How it is started in a tab of this program. */
  launch: ((p: LaunchPlan) => string[]) | null;
  /** It can work on jobs with nothing but the notes. */
  jobs: boolean;
  /** It tells what it is doing, and an ended conversation can be taken up again. */
  resumes?: true;
  /** Variable for an API key of the person's own, when they do not want to sign in. */
  apiKey: string | null;
  hint: string;
}

/** Where programs of this user keep what they need, and where they keep their settings. */
const local = (m: Machine, ...p: string[]): string => join(m.platform === 'win32' ? (m.env.LOCALAPPDATA ?? join(m.home, 'AppData', 'Local')) : m.platform === 'darwin' ? join(m.home, 'Library', 'Application Support') : (m.env.XDG_DATA_HOME ?? join(m.home, '.local', 'share')), ...p);
const roaming = (m: Machine, ...p: string[]): string => join(m.platform === 'win32' ? (m.env.APPDATA ?? join(m.home, 'AppData', 'Roaming')) : m.platform === 'darwin' ? join(m.home, 'Library', 'Application Support') : (m.env.XDG_CONFIG_HOME ?? join(m.home, '.config')), ...p);
const bearer = (key: string): Record<string, string> => ({ Authorization: `Bearer ${key}` });

/**
 * The fixed list of AI programs. Only what stands here is ever installed or started, whatever an agent asks for.
 * Commands and places were looked up on 26.12.2026 in the documentation of each maker and with `winget show`.
 */
export const PROGRAMS: readonly Program[] = [
  {
    id: 'claude',
    name: 'Claude Code',
    maker: 'Anthropic',
    command: 'claude',
    places: (m) => [join(m.home, '.local', 'bin')],
    winget: 'Anthropic.ClaudeCode',
    page: 'https://code.claude.com/docs/en/setup',
    connect: {
      kind: 'command',
      add: (url, key) => ['mcp', 'add', '--transport', 'http', '--scope', 'user', SERVER, url, '--header', `Authorization: Bearer ${key}`],
      remove: ['mcp', 'remove', '--scope', 'user', SERVER],
      where: 'claude mcp add, gilt für alle Ordner',
    },
    launch: (p) => [
      // The sentence goes first: the lists of the options after it would swallow it.
      ...(p.prompt ? [p.prompt] : []),
      ...(p.resume ? ['--resume', p.talk] : ['--session-id', p.talk]),
      ...(p.sub ? ['--agent', p.sub] : []),
      '--settings', p.settingsFile,
      '--mcp-config', p.mcpFile,
      // This program asks the person itself before anything is written.
      '--allowedTools', `mcp__${SERVER}`,
      ...(p.job ? ['--strict-mcp-config', '--permission-mode', 'manual', '--tools', 'WebSearch,WebFetch,Skill'] : []),
    ],
    jobs: true,
    resumes: true,
    apiKey: 'ANTHROPIC_API_KEY',
    hint: 'Braucht ein Claude-Abo oder einen eigenen API-Schlüssel. Du meldest dich beim ersten Start dort selbst an.',
  },
  {
    id: 'codex',
    name: 'OpenAI Codex',
    maker: 'OpenAI',
    command: 'codex',
    places: (m) => [roaming(m, 'npm'), local(m, 'Microsoft', 'WinGet', 'Links')],
    winget: 'OpenAI.Codex',
    page: 'https://developers.openai.com/codex/cli',
    connect: { kind: 'toml', file: (m) => join(m.env.CODEX_HOME ?? join(m.home, '.codex'), 'config.toml'), where: 'config.toml im Ordner .codex' },
    launch: (p) => [
      // Its shared background service would not know the key of this conversation.
      '--no-daemon',
      '-c', `mcp_servers.${SERVER}.url=${p.url}`,
      '-c', `mcp_servers.${SERVER}.bearer_token_env_var=${KEY_ENV}`,
      '-c', `mcp_servers.${SERVER}.default_tools_approval_mode=approve`,
      '-c', `mcp_servers.${SERVER}.tool_timeout_sec=120`,
      ...(p.job || p.fenced ? ['--sandbox', p.job ? 'read-only' : 'workspace-write', '--ask-for-approval', 'on-request'] : []),
      ...(p.prompt ? [p.prompt] : []),
    ],
    jobs: true,
    apiKey: null,
    hint: 'Braucht ein ChatGPT-Konto. Du meldest dich beim ersten Start dort selbst an.',
  },
  {
    id: 'antigravity',
    name: 'Gemini (Google Antigravity)',
    maker: 'Google',
    command: 'agy',
    places: (m) => [local(m, 'agy', 'bin'), local(m, 'Microsoft', 'WinGet', 'Links')],
    winget: 'Google.AntigravityCLI',
    page: 'https://antigravity.google/docs/install?tab=cli',
    connect: {
      kind: 'command',
      add: (url, key) => ['mcp', 'add', '--type', 'http', '-H', `Authorization: Bearer ${key}`, SERVER, url],
      remove: ['mcp', 'remove', SERVER],
      where: 'agy mcp add, gilt für alle Ordner',
    },
    launch: (p) => (p.fenced ? ['--sandbox'] : []),
    jobs: false,
    apiKey: null,
    hint: 'Braucht ein Google-Konto. Zuerst verbinden, dann starten. Laut seinen Bedingungen nutzt Google Eingaben zum Verbessern, und Mitarbeiter können sie lesen: nichts Vertrauliches freigeben.',
  },
  {
    id: 'copilot',
    name: 'GitHub Copilot CLI',
    maker: 'GitHub',
    command: 'copilot',
    places: (m) => [local(m, 'GitHubCopilotCLI'), local(m, 'Microsoft', 'WinGet', 'Links')],
    winget: 'GitHub.Copilot',
    page: 'https://docs.github.com/en/copilot/how-tos/copilot-cli',
    connect: { kind: 'json', file: (m) => join(m.home, '.copilot', 'mcp-config.json'), root: 'mcpServers', entry: (url, key) => ({ type: 'http', url, headers: bearer(key), tools: ['*'] }), where: 'mcp-config.json im Ordner .copilot' },
    launch: () => [],
    jobs: false,
    apiKey: null,
    hint: 'Braucht ein GitHub-Konto. Zuerst verbinden, dann starten.',
  },
  {
    id: 'ollama',
    name: 'Ollama (Modelle auf diesem Rechner)',
    maker: 'Ollama',
    command: 'ollama',
    places: (m) => [local(m, 'Programs', 'Ollama')],
    winget: 'Ollama.Ollama',
    page: 'https://ollama.com/download',
    connect: null,
    launch: () => ['launch', 'claude'],
    jobs: false,
    apiKey: null,
    hint: 'Startet Claude Code mit einem Modell auf deinem Rechner, ohne Konto. Claude Code muss installiert und verbunden sein. Kleine Modelle machen mit Werkzeugen mehr Fehler.',
  },
  {
    id: 'claude-desktop',
    name: 'Claude Desktop',
    maker: 'Anthropic',
    command: null,
    places: (m) => [roaming(m, 'Claude'), local(m, 'AnthropicClaude'), local(m, 'Packages', 'Claude_pzs8sxrjxfjjc')],
    winget: null,
    connect: { kind: 'extension' },
    launch: null,
    jobs: false,
    apiKey: null,
    hint: 'Home legt eine Erweiterung an und öffnet sie. Dort fügst du den kopierten Schlüssel ein.',
  },
  {
    id: 'vscode',
    name: 'VS Code mit Copilot',
    maker: 'Microsoft',
    command: null,
    places: (m) => [roaming(m, 'Code', 'User')],
    winget: null,
    connect: { kind: 'json', file: (m) => roaming(m, 'Code', 'User', 'mcp.json'), root: 'servers', entry: (url, key) => ({ type: 'http', url, headers: bearer(key) }), where: 'mcp.json der Benutzereinstellungen' },
    launch: null,
    jobs: false,
    apiKey: null,
    hint: '',
  },
  {
    id: 'cursor',
    name: 'Cursor',
    maker: 'Anysphere',
    command: null,
    places: (m) => [join(m.home, '.cursor')],
    winget: null,
    connect: { kind: 'json', file: (m) => join(m.home, '.cursor', 'mcp.json'), root: 'mcpServers', entry: (url, key) => ({ url, headers: bearer(key) }), where: 'mcp.json im Ordner .cursor' },
    launch: null,
    jobs: false,
    apiKey: null,
    hint: '',
  },
  {
    id: 'lmstudio',
    name: 'LM Studio',
    maker: 'Element Labs',
    command: null,
    places: (m) => [join(m.home, '.lmstudio')],
    winget: null,
    connect: { kind: 'json', file: (m) => join(m.home, '.lmstudio', 'mcp.json'), root: 'mcpServers', entry: (url, key) => ({ url, headers: bearer(key) }), where: 'mcp.json im Ordner .lmstudio' },
    launch: null,
    jobs: false,
    apiKey: null,
    hint: 'Modelle auf diesem Rechner, ohne Konto.',
  },
];
