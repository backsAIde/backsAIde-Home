# backsAIde Home (Beta)

Notes on your own computer: plain Markdown files in a folder you choose, without an account and without a server.

[Deutsch](README.md) · **English** · [Français](README.fr.md) · [Español](README.es.md)

> **This is a beta.** Much has been checked, but not everything on every computer. Keep a backup of your notes. [What has been tested and what has not](#what-has-been-tested)

**Download:** [Releases](https://github.com/backsAIde/backsAIde-Home/releases) · **Page:** [backsaide.github.io/backsAIde-Home](https://backsaide.github.io/backsAIde-Home/en/) · **Handbook:** [PDF in the release](https://github.com/backsAIde/backsAIde-Home/releases)

## What it does

- **Write and find notes:** Markdown with a live preview, `[[links]]`, tags, templates, daily notes, outline and graph. Pictures, sound, film and PDF appear right in the note. Ctrl K searches all notes and finds every function.
- **Keep order:** several spaces such as “Private” or “Recipes”, each with its own name, colour and folder. Keywords appear by themselves, without changing your notes.
- **Plan:** tasks with dates and reminders, a calendar, boards with cards, quick notes from any program.
- **Find text in pictures and PDFs**, on your own computer.
- **Canvas and drawing:** arrange cards, notes and sketches freely, in the open JSON Canvas format.
- **Collect web pages** as notes, by address or with the extension for Chrome and Edge.
- **Back up** to a stick, a disk or a NAS, by itself and encrypted if you like. Single notes or everything come back byte for byte.
- **E-mail** through IMAP and SMTP; a mail becomes a note with one click.
- **AI agents:** Claude Code, OpenAI Codex, Gemini (Google Antigravity), GitHub Copilot CLI or a model on your own computer can work with your notes. Changes wait for your click unless you decide otherwise.
- **Import** from Obsidian, Evernote, Joplin, Google Keep, HTML and ZIP. The source stays untouched.

The program speaks German, English, French and Spanish.

## Install

| System | File | How |
| --- | --- | --- |
| Windows 10/11, x64 | `backsAIde-Home-Setup-<version>.exe` | Start it. No administrator needed. |
| Linux, x64 | `…-Linux-amd64.deb` | `sudo apt install ./<file>` on Ubuntu, Debian and related systems |
| Linux, x64 | `…-Linux-x86_64.AppImage` | Make it executable and start it |
| macOS, Apple chip or Intel | `…-Mac-arm64.dmg` or `…-Mac-x64.dmg` | Drag it to Applications, see below |

**The packages are not signed with a bought certificate yet.** Compare the checksum with `SHA256SUMS.txt` first.

- **Windows** says “Windows protected your PC”. If the checksum matches, choose “More info” and “Run anyway”. With Smart App Control switched on, Windows does not start the program at all.
- **macOS** refuses the first start. Open System Settings, Privacy & Security, scroll down and choose “Open Anyway”.

### Voice input is installed separately

Dictation and spoken commands are not part of the package. If you want them, install one of these yourself:

- the module “Voice note” under Settings, Modules (about 405 MB, Windows and Linux; everything stays on your computer), or
- a dictation program of your own, for example Wispr Flow or the dictation of macOS.

## What has been tested

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| Automatic tests and clicking through the program | yes | yes, on a test computer | yes, on a test computer |
| Installing and starting | yes | yes, on a test computer | yes, on a test computer |
| Everyday use by people | a little | no | no |

Not tested yet: pen and touch, many kinds of NAS, screen readers, very old computers, and signing in to every AI provider. Please [report](https://github.com/backsAIde/backsAIde-Home/issues) what does not work.

## Privacy and security

No account, no telemetry, no search for updates. Connections are only made for what you switch on; [PRIVACY.md](PRIVACY.md) and the [page](https://backsaide.github.io/backsAIde-Home/en/#privacy) list each one. What an AI agent reads goes to its provider. Report weaknesses privately, see [SECURITY.md](SECURITY.md).

## Code signing policy

See [the page](https://backsaide.github.io/backsAIde-Home/en/#code-signing-policy).

## Build it yourself

Node.js 22.13 or later:

```
npm install
npm run check
npm run installer
```

The installer for your system is then in `out`.

## Licence

Free software under the [GNU AGPL 3.0 or later](LICENSE.txt), © 2026 Timo Kaepplinger. Without warranty, as far as the law allows. Third-party parts are listed in [HERKUNFT.md](HERKUNFT.md).

Obsidian, Evernote, Joplin, Windows, macOS, Claude, Codex, ChatGPT, Gemini, Antigravity, Wispr Flow, GitHub Copilot and Ollama are trademarks of their owners. backsAIde Home is not connected with them.
