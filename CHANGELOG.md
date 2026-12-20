# Changelog

All notable changes to Tasklace are written down in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Until version 1.0.0, a new minor version may change how the application or its files behave.

## [Unreleased]

## [1.1.0] - 2026-12-20

A dark theme and custom themes, with the Windows files still not signed.

### Added

- Themes, chosen in Tasklace settings and kept on each computer, never in a plan: Sand & Graphite, the new dark theme Graphite, or the same as the system. The PDF keeps its white page whatever the theme.
- Custom themes: a small file of 17 colors, added from Tasklace settings or put into the themes folder, with a warning when some of its colors are too close to read easily. `docs/themes.md` describes the file.

### Fixed

- On Windows, opening or saving a plan no longer waits, for up to eight seconds, when another program such as an antivirus holds the list of recent projects.

## [1.0.0] - 2026-12-19

The first stable version, for Linux and Windows, with the Windows files still not signed.

### Added

- A promise of compatibility, in `docs/compatibility.md`: every 1.x version of Tasklace shares a plan with every other 1.x version, on a local network as through a relay, and a relay of any 1.x version serves them all. Version 0.5 already shares a plan with version 1.0.

### Changed

- Electron 44.13.3, with the security fixes of Chromium, V8 and Node.js it brings.
- `ws` 8.23.4 in the application and in the relay, which no longer slows down on a stream of very small pieces of data.

## [0.5.0] - 2026-11-29

The final file format, and the relay guide as a PDF, as a preview, with the Windows files still not signed.

### Added

- The guide to setting up a relay, as a PDF attached to each release, to print or hand on to an IT department.
- A description of the `.tasklace` file and of the JSON export, in `docs/file-format.md`.

### Changed

- The `.tasklace` format is final: every file written by any version of Tasklace, from the preview 0.1 on, opens in every later version. A plan now carries the version of its format, and a file, a shared plan or a change that comes from a newer version of Tasklace is refused with a message asking to update Tasklace, instead of being taken as damaged.
- The JSON export is version 2 and writes every field, `null` included. Exports of the previews 0.1 to 0.4 are still imported.
- The previews 0.1 to 0.4 do not open a plan created by this version, cannot join a plan it shares on a local network, and cannot join a plan it creates through a relay.

## [0.4.0] - 2026-11-25

Much faster work on very large plans, as a preview, with the Windows files still not signed.

### Changed

- Editing a very large plan stays immediate: a change now redoes only what it touches in the project, the table and the links between tasks, and the schedule is worked out again from what changed, so renaming a task or changing a link no longer slows down as the plan grows, up to 50,000 tasks.
- A large plan appears sooner once opened, and Tasklace says when it is opening a plan, receiving many changes or getting the plan ready, instead of seeming frozen.
- The relay image runs on Node 24.22.3, and its Docker Compose file with Caddy 2.11.9 rebuilt.

### Security

- Tasklace and the relay run with `ws` 8.23.0, which cuts a connection that keeps sending pings without reading the answers, instead of letting it fill the memory.

## [0.3.0] - 2026-11-15

Linux packages for Fedora and openSUSE too, as a preview, with the Windows files still not signed.

### Added

- A Linux package for Fedora and openSUSE, `.rpm`, which keeps the sandbox of the application on and makes Tasklace open `.tasklace` files and Tasklace links, like the `.deb` package.

## [0.2.0] - 2026-11-14

The first version for Linux, as a preview, with the Windows files still not signed.

### Added

- A Linux package for Debian, Ubuntu and Linux Mint, with the sandbox of the application on, which makes Tasklace open `.tasklace` files and Tasklace links.

### Changed

- The relay runs with `ws` 8.22.2, and its Docker Compose file with Caddy 2.11.9.

### Fixed

- A member of a plan shared through a relay who misses a change now reads the plan again from its start, and is told if its plan may still differ from the plan of the others.
- A relay no longer gives two messages the same number, or loses the first one for newcomers, when a member joins a room still being created.

## [0.1.0] - 2026-11-01

The first public version: a preview for Windows, not signed yet.

### Added

- Planning that follows the rules of the Gantt method: tasks, milestones, summary tasks, the four dependency types with lags and leads, split tasks and working calendars, to the quarter hour.
- A task table and a timeline side by side, with undo and redo, keyboard shortcuts and project settings.
- Tags that color the bars, and the conflicts of a person or a team working on two tasks at once.
- Advanced options, off by default: critical path with floats, date constraints and deadlines, and a baseline.
- `.tasklace` project files, saved automatically with a local copy, and CSV and JSON import and export.
- PDF export with a live preview, on one page or a grid of pages.
- Real-time collaboration on a local network with a short code, or from anywhere through an end-to-end encrypted relay that a school or a company hosts, with a guide to set it up.
- A portable Windows executable and an installer.
- Tasklace settings for this computer, with the version in use and a check for new versions at most once a day, at launch, that can be turned off; Tasklace never updates itself.
- On Windows, `.tasklace` files and Tasklace links open with Tasklace once the person agrees: the installer asks on its own page, before installing, and the first launch asks when no installer did; the uninstaller removes what it set up and keeps the plans, and a link opens the Join window filled in, never joining on its own.

[Unreleased]: https://github.com/GFayrr/tasklace/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/GFayrr/tasklace/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/GFayrr/tasklace/compare/v0.5.0...v1.0.0
[0.5.0]: https://github.com/GFayrr/tasklace/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/GFayrr/tasklace/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/GFayrr/tasklace/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/GFayrr/tasklace/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/GFayrr/tasklace/releases/tag/v0.1.0
