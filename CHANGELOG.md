# Changelog

What changed for players in each release. For the full technical history, see
`git log`.

## [0.1.0] - 2026-12-23

First release of BrowserQuest as a webxdc app.

### Added

- Everyone who has the game open in a chat plays in the same world, without any
  server. The world continues when the player whose app runs it leaves. This
  needs a messenger with realtime channels, such as Delta Chat; in others you
  play alone.
- Your character, equipment and achievements are saved in the chat and are the
  same on all your devices.
- The game fits any screen, including phones held upright.

### Fixed

- Several bugs of the original game that show up when playing together, such as
  dead monsters and players that stay behind as ghosts.
