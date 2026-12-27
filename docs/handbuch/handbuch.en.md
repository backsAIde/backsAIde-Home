# backsAIde Home handbook

Beta · Windows, Linux and Mac

## Before you start

backsAIde Home keeps your notes on your own computer. Every note is an ordinary text file in a folder you choose. There is no account and no server.

**As delivered, backsAIde Home does not access the internet, only when you ask for it.** Where something needs a connection, it says so.

**This is a beta.** Much has been checked, but not everything on every computer. So set up a backup first (chapter “Backing up and restoring”). Report problems at github.com/backsAIde/backsAIde-Home/issues. Do not put private notes there.

Not tested yet: pen and touch, many kinds of NAS, screen readers, very old computers, and signing in to every AI provider. On a Mac, only a test computer has started the program so far.

## Installing

Download the file for your computer from the release page: github.com/backsAIde/backsAIde-Home/releases.

### Compare the checksum

The packages do not carry the signature of a bought certificate yet. So compare the checksum with the file `SHA256SUMS.txt` of the same release:

- Windows, in PowerShell: `Get-FileHash <file>`
- Linux: `sha256sum <file>`
- Mac, in the terminal: `shasum -a 256 <file>`

### Windows 10 and 11

1. Start `backsAIde-Home-Setup-<version>.exe`.
2. If Windows says “Windows protected your PC” and the checksum matches, choose “More info” and “Run anyway”.
3. The program opens. You do not need to be an administrator.

With Smart App Control switched on, Windows does not start the program. For now the only way is to wait for a signed version. Do not switch the protection off just for this program.

### Linux

- Ubuntu, Debian and related systems: `sudo apt install ./<file>.deb`
- Others: make the `.AppImage` file executable and start it. On Ubuntu and Debian, prefer the `.deb`: there the AppImage often runs without the Chromium sandbox, a second protection against manipulated web pages and mails.

On Linux, Home remembers the passwords of mailboxes only when a keyring is running (GNOME Keyring or KWallet). Without one they are not stored.

### Mac

1. Open the right file: `arm64` for Apple chips, `x64` for Intel.
2. Drag backsAIde Home to the Applications folder and start it.
3. macOS refuses the first start. Open System Settings, Privacy & Security, scroll down and choose “Open Anyway”.

### New versions and removing it

Under Settings, About, “Check for a new version” asks GitHub once. “Check once a day” is off as delivered. GitHub learns your IP address, but nothing from your notes.

- **Windows:** “Download” fetches the package and checks that the maker signed it. “Install” saves everything, installs and starts Home again. Neither ever happens by itself.
- **Linux and Mac:** “To the download page” opens the page in your browser. Install the new version over the old one.

Notes and settings stay. When you uninstall Home, your notes stay where they are.

## The first start

Home asks where your notes should be:

- **Start fresh** creates an empty notes folder.
- **Open an existing folder** uses a folder you already have, for example from Obsidian. No file is changed when it is opened.

You change the language of the program under Settings, Appearance: German, English, French or Spanish.

All functions have an icon at the top of the window. **Ctrl K** opens the search. It finds notes, and every function when you type its name. On a Mac, use the command key ⌘ instead of Ctrl everywhere.

### Taking over notes from backsAIde

You have a backsAIde server and want its notes in Home? It takes two steps:

1. Open backsAIde in the browser. In the menu, click **About backsAIde and export**, then **Download export**. You get a ZIP file.
2. In Home, open the settings, **Notes folder**, and choose **file** next to **Import notes**. Pick the ZIP file.

The notes are then in a new folder, with their folders, attachments and canvases. Your server and the notes you already have stay as they are. Views from backsAIde come along as files, but Home does not show them. The date of change is the day of the export.

This is a single copy: Home and the server do not sync afterwards. The ZIP file is not encrypted. Delete it when you no longer need it.

## Writing notes

- **Ctrl N** creates a new note. It is saved by itself.
- `[[` links another note, `#` sets a tag.
- **Ctrl E** switches between writing and reading.
- Drag pictures and files into the note. Pictures, sound, film and PDF appear right in it.
- **Ctrl D** opens the daily note of today.
- The history shows earlier versions of every note and brings them back.

When another program changes the same note, neither version is lost. Home asks you which one counts.

### Folders beside the note

The button at the top left, or **Ctrl Shift E**, shows and hides the folder tree. Drag a note to move it. A right click shows what else you can do. Drag the edge of the tree to make it wider or narrower.

### Links and mentions

- Rest the mouse on a link to see the beginning of the note. While writing, hold Ctrl as well.
- Below the note you see where it leads, what links to it, and where its name stands without a link. “Link” turns such a name into a link.

### Extract and merge

Both are under “More functions” (three dots) and in the search.

- **Extract as a note of its own:** Select the text. Without a selection Home takes the section the cursor is in. A link stays in the old place.
- **Merge with another note:** The text goes to the end of the other note, links follow, and the old note is then in the bin.

Right afterwards, “Undo” takes everything back. Later, use the history.

### Turning functions on and off

Under Settings, Modules, each of these functions has a switch. There you also turn on folding headings and lists, aligning cards, and the question about attachments when you delete a note. Line numbers, indent guides and a limited reading width are under Appearance. No switch changes your notes.

### Spaces

You can have several spaces, such as “Private” and “Recipes”, each with its own name, colour and folder. One click switches between them.

### Canvas and drawing

On the canvas you arrange cards, notes and pictures freely and connect them. For drawing there are a pen, a fountain pen, a highlighter, shapes and text.

## Planning

- **Tasks** (Ctrl T) gathers all tasks from your notes. A task can have a date, a repetition and a reminder.
- **Calendar** shows tasks, appointments and daily notes.
- **Boards** arrange cards in columns, for example “Open” and “In progress”.
- **Quick note** takes something down from any program with a keyboard shortcut. Set it under Settings, Planning.

Reminders only come while Home is running. “Keep running in the background” keeps it ready after you close the window.

## Backing up and restoring

Under Settings, Backup you choose a place: a stick, a second disk or a NAS. A folder on the same disk does not help when the disk breaks. Home warns you about that.

- The backup is encrypted if you like. You see the **recovery key** only once. Print it. Without it nobody can open the backup on another computer.
- Automatic backups run every hour, every day or at a fixed time. On Windows this also works while the program is closed.
- Under the backups you can restore single notes or everything.

## Voice input

**Voice input is not part of the package. You install it yourself.** There are two ways:

1. **The module “Voice note”**: load it under Settings, Modules (about 405 MB). It runs entirely on your computer. There is no module for the Mac yet.
2. **A dictation program of your own**: for example Wispr Flow or the dictation of macOS. By its own account, Wispr Flow processes your voice on the internet.

After that:

- **F9** writes what you say where the cursor is.
- **F8** controls the program: “Open the calendar”, “Put milk on the shopping list”. With a dictation program of your own, tick “I speak into my own dictation program” there once.
- “What can I say?” shows examples. Home understands most ways of saying things in German, and fewer in the other languages.

Deleting and sending always ask first. A question from an agent can never be answered by voice.

### When speaking does not work

Every computer and every microphone is different. Go through these points in order:

1. Is the right microphone chosen in the sound settings, and does the bar move?
2. May the program use the microphone (privacy settings of the system)?
3. Do the dictation program and Home run with the same rights, neither as administrator?
4. Is the cursor in the right field?
5. If Enter comes too early, set a longer pause in the dictation program.

## AI agents

An agent such as Claude Code or OpenAI Codex reads your notes and writes in them. You need an account of your own with its provider. What the agent reads goes to that provider.

1. Open Settings, Agents. It shows which programs are there.
2. On Windows, “Install” fetches the program. On Linux and Mac, a button opens the instructions of the maker.
3. “Start” opens a session. The first time, you sign in with the provider.

Out of the box, every change to your notes waits for your click. You can limit an agent to folders or to reading only. E-mails never go out without your click.

Commands you allow an agent in the terminal can affect more than your notes. Read the question before you agree.

## E-mail

Under Settings, E-mail you set up a mailbox through IMAP and SMTP. Home loads pictures from the internet only when you click. A mail can be kept as a note.

## Collecting web pages

A page from the internet becomes a note through its address. There is an extension for Chrome and Edge. Settings, Notes explains how to load it into the browser.

## Search by meaning

This module finds notes that say the same thing in other words. Load it under Settings, Modules (about 322 MB). It works on your computer. It does not exist for Macs with an Intel chip yet.

## Security and privacy

- Notes are stored **unencrypted** in your folder. The start password only locks the program. To encrypt the disk, use BitLocker (Windows), LUKS (Linux) or FileVault (Mac).
- **As delivered, backsAIde Home does not access the internet, only when you ask for it.** It connects only for what you switch on or click: mailbox, agent, module, web page, dictionary, news from GitHub, new version.
- Under Settings, Notes, you leave folders out of the search, the keywords and the graph. This is no protection: they stay visible in the overview.
- All details are in the file PRIVACY.md of the project.

## Where things are

| What | Where |
| --- | --- |
| Notes | in the folder you chose |
| Deleted notes | `.trash` in that folder |
| Settings, Windows | `%APPDATA%\backsAIde Home` |
| Settings, Linux | `~/.config/backsAIde Home` |
| Settings, Mac | `~/Library/Application Support/backsAIde Home` |

## Important keys

| Key | What it does |
| --- | --- |
| Ctrl K | Search, find a function |
| Ctrl N | New note |
| Ctrl O | All notes |
| Ctrl D | Daily note of today |
| Ctrl T | Tasks |
| Ctrl J | Agents |
| Ctrl M | E-mails |
| Ctrl E | Write or read |
| Ctrl Shift E | Show or hide the folder tree |
| Ctrl Shift X | Fold or unfold a section |
| F8 | Control by voice |
| F9 | Dictate |
| Ctrl Comma | Settings |
| Esc | Close |

## Licence and contact

Free software under the GNU AGPL 3.0 or later, © 2026 Timo Kaepplinger. Without warranty, as far as the law allows. Contact: info@backsaide.de. Imprint: backsaide.de/en/imprint.

Names mentioned are trademarks of their owners. backsAIde Home is not connected with them.
