# Privacy

As of 27 December 2026, version 0.8.0 beta. The [German text](DATENSCHUTZ.md) is the complete one.

Responsible for this page and the program: Timo Kaepplinger, address in the [imprint](https://backsaide.de/en/imprint/), info@backsaide.de.

**As delivered, backsAIde Home does not access the internet, only when you ask for it.**

backsAIde Home runs on your computer. There is no account, no server of the maker and no analytics. The maker receives no data. The program looks for new versions only when you click, or when you switch on the daily check.

## When a connection is made

| Occasion | To | At first |
| --- | --- | --- |
| Mailbox set up | The IMAP and SMTP servers you enter, always encrypted | off |
| “Load pictures” in an email | The sender's server. It learns your IP address and that you opened the mail. | off, one click per mail |
| Spell check | A dictionary from a server of Google. Your texts are not sent. | off |
| Agent started or connected | The agent talks to its provider (Anthropic, OpenAI, Google, GitHub and others). What it reads in your notes and in mailboxes you released goes there, under the terms you accepted with that provider. | off |
| Installing an agent | Windows: winget and the maker of the program. Linux and Mac: the maker's page in your browser | only on a click |
| “News from GitHub” | api.github.com. GitHub learns your IP address, nothing from your notes. | off |
| Loading a module (voice note, search by meaning) | GitHub and Hugging Face. Both learn your IP address, nothing from your notes. | only on a click |
| “Check for a new version” | api.github.com. GitHub learns your IP address and a browser name, nothing from your notes. | only on a click |
| “Check once a day” | the same, once a day while the program runs | off |
| Downloading a new version (Windows) | GitHub. The file is checked before it is installed. | only on a click |
| Clipping a web page | The page and the places its pictures come from, as with a visit in a browser. No cookies. | only on a click |
| Clicking a link | Opens your browser | only on a click |

## On your computer

- Notes and attachments are stored unencrypted in your folder so that other programs can open them. The start password locks the program; it does not encrypt your notes.
- Mailbox passwords and the backup key are encrypted with the protection of your system: DPAPI on Windows, the keychain on a Mac, GNOME Keyring or KWallet on Linux. If Linux has no keyring running, they are not saved.
- Text in pictures and PDFs, keywords, search by meaning and voice notes are worked out on this computer. Nothing of it is sent.
- The microphone is only on while its window is open. There is no wake word. If you use a dictation program of your own, its maker processes your voice.
- Record other people only if they agree.
- Agents may read what you release. By default they may only change a note after your click, and they never send email without it. In a session of its own, an agent can also use files and the internet under its own rules.

## Removing everything

Uninstall the program, then delete its data folder: `%APPDATA%\backsAIde Home` (Windows), `~/.config/backsAIde Home` (Linux), `~/Library/Application Support/backsAIde Home` (Mac). Your notes and backups are only ever deleted by you.
