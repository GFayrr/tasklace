# Tasklace

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg">
  <img alt="Tasklace — desktop Gantt charts with real-time collaboration" src=".github/assets/banner-light.svg">
</picture>

[![CI](https://img.shields.io/github/actions/workflow/status/GFayrr/tasklace/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/GFayrr/tasklace/actions/workflows/ci.yml)
[![License: AGPL-3.0-or-later](https://img.shields.io/badge/license-AGPL--3.0--or--later-1E3A5F?style=flat-square)](LICENSE)
[![Status: stable](https://img.shields.io/badge/status-stable-1E3A5F?style=flat-square)](#roadmap)
[![Node.js 24](https://img.shields.io/badge/node-%E2%89%A5%2024-1E3A5F?style=flat-square)](https://nodejs.org/)

A simple desktop application to create, edit, share and export Gantt charts, faithful to the rules of the Gantt method.

> [!IMPORTANT]
> Tasklace 1.0.0 is the first stable version: planning, project settings, PDF export, and real-time collaboration on a local network or through an end-to-end encrypted relay, for Linux and Windows. The Windows files are not signed, so Windows warns before running them, as the [code signing policy](#code-signing-policy) explains.

Tasklace is designed for students and professionals who want clear project plans without a steep learning curve. Every action should be obvious to a non-technical user: advanced features exist, but none is imposed.

## Table of Contents

- [Background](#background)
- [Features](#features)
- [Install](#install)
- [Uninstall](#uninstall)
- [Usage](#usage)
- [Roadmap](#roadmap)
- [Security](#security)
- [Code signing policy](#code-signing-policy)
- [Development](#development)
- [Maintainers](#maintainers)
- [Acknowledgements](#acknowledgements)
- [Contributing](#contributing)
- [License](#license)

## Background

Most Gantt tools are either heavyweight project-management suites or online services that keep your data on their servers. Tasklace aims for the middle ground:

- **Strict Gantt rules**: tasks, milestones, summary tasks, the four dependency types, working calendars, progress and critical path.
- **Quarter-hour precision**: durations in hours and minutes, by quarter hours, spread over working days.
- **Collaboration without an account**: people join a plan with a code on the local network, or with a link through an end-to-end encrypted relay that any school or company can host.
- **Offline first**: every member keeps a copy of the plan on their computer, and changes are merged when they reconnect.
- **Lightweight exports**: vector PDF files with selectable text.

## Features

### Planning

- Dates worked out from the project start, task start dates, durations and dependencies.
- Finish-to-start, start-to-start, finish-to-finish and start-to-finish dependencies, with lags and leads in working hours; dependency cycles are refused.
- Milestones, nested summary tasks with duration-weighted progress, and WBS numbering (1, 1.1, 1.2…).
- Split tasks: one task made of several blocks separated by interruptions, each block able to wait for another task or block.
- Working calendars: working weekdays, one or more daily time ranges and days off; no public holiday is assumed.
- Hours per day and an optional daily start time for each task.

### Working with the plan

- A task table and a timeline side by side: edit names, durations, dates, progress, predecessors and tags in the table; drag and stretch bars, and link tasks or blocks by dragging on the timeline.
- Zoom by hour, day, week or month, with non-working time shaded and a line for today.
- Undo and redo that never touch the changes of others, and keyboard shortcuts for every common action.
- Project settings in one window: name and start, working days, working hours to the quarter hour and days off, each change applied at once and undone with Ctrl+Z.

### Tags and conflicts

- Optional tags that color the bars: a 12-color palette, any custom color, and automatic patterns when two colors could be confused, including for color-blind readers and grayscale prints.
- Tags that represent a person or a team: overlapping work is detected to the quarter hour and listed as grouped conflict periods, without moving anything.

### Advanced options

Off by default, each one turned on per project:

- **Critical path**: total and free floats in the table, critical tasks underlined on the timeline, and how far the others can slip.
- **Date constraints**: a date a task must finish on and a deadline, each missed date marked and listed with the conflicts.
- **Baseline**: freeze the plan, then see where each task was planned and how many working days later or earlier it now ends.

### Files and exports

- `.tasklace` project files: compressed, checksummed and fully checked before opening, so that a damaged or forged file is refused without ever being loaded. Their [format](docs/file-format.md) is described, and every file written by any version, previews included, will open in later versions.
- Automatic saving, a local copy of every project, and the last three projects at hand.
- CSV import and export for Excel or LibreOffice, with regional dates and separators, errors reported by row and column, and protection against formula injection.
- JSON import and export: compact documents with dates in clear text.
- PDF export: A4, A3 or US Letter, the whole project or chosen days, an automatic or chosen zoom, optional columns and a live preview. Text is never smaller than 10 points; a large plan is printed on a grid of pages that repeat the names and the time scale.

### Collaboration

- **On the local network**: share a plan and give the people near you its six-character code; they find it nearby or type the address of the host. Newcomers join in read only until the host lets them edit.
- **From anywhere, through a relay**: share a plan through the relay of your school or company and send one of its two links, to edit or to view. A plan joined this way stays on your computer and, when your system has a vault for its link, reopens from the recent projects.
- People in a shared plan see who is there and which task each one has selected.
- Every 1.x version shares a plan with every other 1.x version, and a relay of any 1.x version serves them all ([compatibility](docs/compatibility.md)).
- A shared plan keeps going on its own: a lost connection comes back without any action, on the local network someone else takes over when the host leaves, and changes made offline are shared on return, or kept in a copy of your own when you were in read only.

### Themes

Available from the version that follows 1.0.0.

- A light theme, a dark one, or the same as the system, chosen on each computer and never written in a plan.
- Custom themes: a small file of 17 colors, checked before use, with a warning when some are too close to read easily ([how to write one](docs/themes.md)).

## Install

Download Tasklace from the [releases](https://github.com/GFayrr/tasklace/releases).

### Linux

The `.deb` package comes with version 0.2.0 and later, the `.rpm` package with version 0.3.0 and later. Both are for 64-bit Intel or AMD processors.

**`Tasklace-<version>-amd64.deb`** is for Debian, Ubuntu, Linux Mint and the systems built on them. It is tested on Ubuntu 24.04, and its dependencies are checked on Debian 12 and 13 and Ubuntu 22.04 and 26.04. Open it with your software center, or install it in a terminal, which asks for the password of an administrator:

```sh
sudo apt install ./Tasklace-<version>-amd64.deb
```

**`Tasklace-<version>-x86_64.rpm`** is for Fedora and openSUSE. It is installed, tested, upgraded and removed on Fedora 45, its dependencies are checked on Fedora 44, and it is installed and removed on openSUSE Leap 16.0 and Tumbleweed. Install it in a terminal; the package is not signed, which Fedora accepts as it is and openSUSE asks you to allow:

```sh
sudo dnf install ./Tasklace-<version>-x86_64.rpm                          # Fedora
sudo zypper install --allow-unsigned-rpm ./Tasklace-<version>-x86_64.rpm  # openSUSE
```

Either package makes Tasklace open `.tasklace` files and Tasklace links, and keeps the sandbox of the application on. At its first launch, Tasklace asks whether it checks for new versions, at most once a day when it starts; nothing is sent before you chose; the [privacy policy](PRIVACY.md) tells what this check sends. Tasklace never updates itself: it only tells you when a new version is out.

To make sure a file is the one this project built, check it against `SHA256SUMS.txt`, published with each release, from the folder that holds them both:

```sh
sha256sum --check --ignore-missing SHA256SUMS.txt
```

### Windows

For Windows 10 or 11:

- **`Tasklace-<version>-portable.exe`** runs with a double-click, with nothing to install. Keep it where you like, for example in your documents or on a USB stick.
- **`Tasklace-<version>-setup.exe`** installs Tasklace for your account, without administrator rights, with a shortcut in the Start menu. Started as an administrator, it can also install Tasklace for everyone who uses the computer; each person then makes the two choices below at their first launch.

The installer asks before installing, and the portable version at its first launch, whether Tasklace opens `.tasklace` files and Tasklace links, and whether it checks for new versions, at most once a day when it starts; nothing is sent before you chose; the [privacy policy](PRIVACY.md) tells what this check sends. Tasklace never updates itself: it only tells you when a new version is out.

The Windows files are not signed, so Windows warns before running them. SmartScreen shows “Windows protected your PC”: choose **More info**, then **Run anyway**. With Smart App Control on, Windows 11 does not run an unsigned program at all, so Tasklace cannot run on that computer for now.

To make sure a file is the one this project built, compare its fingerprint with the line of `SHA256SUMS.txt`, published with each release, in PowerShell, putting the version in the name of the file; PowerShell writes it in capitals, which does not matter:

```powershell
Get-FileHash .\Tasklace-0.1.0-portable.exe -Algorithm SHA256
```

To install Tasklace on many computers, an IT department can run the installer silently with `/S`. Both choices are then on; `/NOASSOCIATE` keeps Tasklace from opening files and links, and `/NOUPDATECHECK` turns the check for new versions off.

### From the source code

Tasklace can also be run from the source code, which needs [Node.js](https://nodejs.org/) 24 LTS and npm:

```sh
git clone https://github.com/GFayrr/tasklace.git
cd tasklace
npm install
npm run dev
```

### Hosting a relay

A relay lets people share plans from anywhere. It is a small Node.js server that a school or a company runs on its own machine, with Docker and Caddy, behind Apache or nginx, or on its own with systemd. The guide [Working remotely: setting up a relay](docs/working-remotely.md) walks an IT department through every step. From version 0.5.0 on, each release also carries it as a PDF to print or hand on.

## Uninstall

### Linux

Remove Tasklace with your software center, or in a terminal:

```sh
sudo apt remove tasklace     # Debian, Ubuntu, Linux Mint
sudo dnf remove tasklace     # Fedora
sudo zypper remove tasklace  # openSUSE
```

Your projects stay wherever you saved them. What Tasklace keeps for you also stays, in `~/.config/Tasklace`: local copies of your projects, plans joined through a relay and changes kept apart, the list of recent projects, your settings, your custom themes, the links of shared plans and the log of errors. Delete this folder to remove them as well.

### Windows

- **Installed version**: remove Tasklace in **Settings**, **Apps**, **Installed apps** (**Apps & features** on Windows 10). The uninstaller also stops Tasklace from opening `.tasklace` files and links, unless another copy opens them.
- **Portable version**: open **Tasklace settings**, from the Tasklace menu at the end of the toolbar or at the foot of the welcome screen, turn off **Open Tasklace files and links with this copy**, then delete the executable.

Your projects stay wherever you saved them. What Tasklace keeps for you also stays, in `%APPDATA%\Tasklace`: local copies of your projects, plans joined through a relay and changes kept apart, the list of recent projects, your settings, your custom themes, the links of shared plans and the log of errors. Delete this folder to remove them as well; to open it, type `%APPDATA%\Tasklace` in the address bar of the File Explorer.

If a portable copy was deleted while it still opened `.tasklace` files, Windows offers to choose another program for them; to remove what it set up, run in PowerShell:

```powershell
reg delete HKCU\Software\Classes\Tasklace.Project /f
reg delete HKCU\Software\Classes\tasklace /f
reg delete HKCU\Software\Classes\.tasklace /ve /f
```

## Usage

1. On the welcome screen, choose **New project**, **Open…** a Tasklace project, **Import…** a CSV or JSON file, or **Join…** a plan shared with you.
2. Add tasks in the table, then set their durations and predecessors; the dates are worked out at once and drawn on the timeline.
3. Open **Project settings** (the gear next to the project name, or Ctrl+,) to set the start, the working calendar, the tags and the advanced options.
4. Use **Export** for a CSV table, a JSON file or a PDF.
5. Use **Share** to work with others, on this network with a code, or through a relay with a link.

Projects are saved automatically.

## Roadmap

- [x] Working-time calendar
- [x] Scheduling engine: dependencies, summaries, split tasks, critical path
- [x] Tags and person or team conflict detection
- [x] Project file format, validation, JSON and CSV import and export
- [x] Desktop application and user interface
- [x] PDF export
- [x] Real-time collaboration on the local network
- [x] End-to-end encrypted relay and deployment guide
- [x] Portable Windows executable and installer (not signed)
- [x] Linux packages, `.deb` and `.rpm`

Linux is the priority, since it needs no paid certificate; Windows stays available with unsigned files, and the code stays cross-platform so that a macOS version can follow. The [roadmap](docs/roadmap.md) tells what comes next, what may come later and what is not planned.

## Security

Tasklace treats every file it opens and every message it receives as untrusted:

- Project files and network messages are size-limited and fully validated before use; files are decoded in an isolated worker with capped memory.
- The desktop shell runs with context isolation, a sandbox and a strict content security policy, and loads no remote content.
- On the local network, everything is encrypted after a key exchange based on the join code (CPace), and only computers on a private network are accepted.
- Through a relay, plans and presence are encrypted end to end (AES-256-GCM) and every change is signed (Ed25519); the relay stores and passes on messages it cannot read. Links are kept in the vault of the system, or not kept at all when it has none.

What leaves your computer, when and to whom, is described in the [privacy policy](PRIVACY.md).

To report a vulnerability, do not open a public issue: follow the [security policy](SECURITY.md).

## Code signing policy

The Linux packages are not signed either: a `.deb` installed from a file does not need to be, Fedora installs the `.rpm` as it is, and openSUSE once you allow it, as [Install](#linux) shows. The Windows files are not signed for now, and will stay so until the project has a way to sign them that keeps it independent. The project has applied to [SignPath Foundation](https://signpath.org/), which signs open source software for free; if it is accepted, the releases that follow will be signed with its certificate, and this section will say so. Until then, `SHA256SUMS.txt`, published with each release, lets you check that a file is the one this project built.

- **What will be signed**: only the files built from this repository, the Tasklace executable, the portable executable, the installer and its uninstaller, built by continuous integration from a version tag. The files of other projects that Tasklace ships, such as the libraries of Electron, are not signed by this project.
- **Who does what**: [@GFayrr](https://github.com/GFayrr) writes and reviews the code, and approves each release by hand before it is published.
- **Privacy**: Tasklace sends nothing to the project, about you or your plans; the [privacy policy](PRIVACY.md) tells what leaves your computer, when, and to whom.

## Development

### Commands

| Command                 | Purpose                                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `npm run dev`           | Start the desktop application in development mode                                                                |
| `npm run build`         | Build the main process, the preload bridge and the page                                                          |
| `npm test`              | Run unit and property-based tests with coverage                                                                  |
| `npm run test:watch`    | Run tests in watch mode                                                                                          |
| `npm run test:e2e`      | Build, then test the running application end to end                                                              |
| `npm run bench`         | Check performance on 10,000 tasks and 20,000 links                                                               |
| `npm run bench:growth`  | Check that key operations grow as their complexity says                                                          |
| `npm run pdf:compare`   | Print three sample plans with both PDF engines and compare them                                                  |
| `npm run dist`          | Build the Windows files, on Windows only                                                                         |
| `npm run dist:linux`    | Build the Linux packages; the `.rpm` needs `rpmbuild` (package `rpm` on Debian or Ubuntu, `rpm-build` on Fedora) |
| `npm run test:packaged` | Test the built application given by `TASKLACE_PACKAGED_APP`                                                      |
| `npm run icons`         | Make the icons again from their SVG files                                                                        |
| `npm run lint`          | Type-check TypeScript and Svelte, lint with ESLint                                                               |
| `npm run format`        | Format the code with Prettier                                                                                    |
| `npm run format:check`  | Check formatting without changing files                                                                          |

### Tests

The test suite covers edge cases extensively and uses property-based testing to check scheduling invariants, merges and data exchange on thousands of random projects, and to make sure that no malformed input is ever accepted. Every file keeps at least 90% coverage. Continuous integration runs formatting, linting, unit tests and end-to-end tests on Windows and Linux, the unit tests again in two time zones far from UTC, the growth checks of key operations, builds and checks the relay image, and builds the Linux and Windows files, installs them and tests them installed, for every push and pull request.

### Project structure

```
src/core/            pure logic, independent of any user interface
  baseline/          baseline plan snapshots
  calendar/          working-time calendar and task time slots
  collaboration/     shared plan protocol, people and rights, succession, join code, CPace and encrypted channel,
                     relay links, keys, encrypted envelopes and members
  exchange/          JSON and CSV import and export
  file/              .tasklace project file: header, checksum and defensive reading
  model/             project data types
  print/             printed page layout, drawing orders and their checks, SVG
  scheduling/        dependency graph, forward and backward passes, summaries, WBS
  shared/            shared Yjs document, merge repairs and fractional ordering
  tags/              tag colors, patterns and person or team conflicts
  testing/           test helpers and random data generators
  theme/             themes, their files and the contrast of their colors
  validation/        validation of untrusted project data
src/main/            Electron main process: window, security, files, file worker, PDF printing, host server, discovery,
                     relay connection and links kept in the system vault, themes folder
src/preload/         minimal typed bridge between the page and the main process
src/renderer/        Svelte user interface: theme, messages, schedule worker, components, printed pages
relay/               relay server (Node.js and ws), its Dockerfile and Docker Compose file with Caddy
docs/                roadmap, the guide to setting up a relay, the description of the file format, the compatibility between versions and how to write a theme
tests/e2e/           end-to-end journeys in the running application (Playwright)
tests/file/          .tasklace files with real compression and generated decompression bombs
tests/fixtures/      large test projects and PDF sample plans generated from fixed seeds
tests/packaged/      the built application and its packages, tested as installed, run in CI
tests/growth/        growth checks of key operations, run in CI
tests/perf/          performance benchmark
tests/pdf-compare/   comparison of the two PDF engines on the sample plans
tests/repository/    repository checks: small text fixtures, no text written in a component, comments, wording
```

## Maintainers

[@GFayrr](https://github.com/GFayrr)

## Acknowledgements

Tasklace is built on [Electron](https://www.electronjs.org/), [Svelte](https://svelte.dev/) and [Yjs](https://yjs.dev/), with cryptography from [noble](https://paulmillr.com/noble/), WebSockets from [ws](https://github.com/websockets/ws), PDF writing from [PDFKit](https://pdfkit.org/) and the [Jost](https://github.com/indestructible-type/Jost) typeface.

## Contributing

The project is at an early stage and is not accepting pull requests yet. Bug reports and suggestions are welcome in the [issue tracker](https://github.com/GFayrr/tasklace/issues); the [contributing notes](CONTRIBUTING.md) tell how to make them most useful.

## License

[AGPL-3.0-or-later](LICENSE) © Fayr

The Jost font is embedded under the [SIL Open Font License 1.1](src/renderer/public/fonts/OFL.txt).
