# Changelog

What changed for players in each release. For the full technical history, see
`git log`.

## [0.1.1] - 2026-12-23

### Fixed

- Phones: the picture no longer stays behind when you walk through a door, which
  left you invisible until you turned the phone or opened the app again.
- Phones: chat reaches everyone who sees you on their screen, and players with
  phones of different sizes no longer miss each other.
- Playing on several devices: progress that arrives late from one of them no
  longer replaces better equipment and achievements.
- New equipment is kept if you die or close the app right after picking it up,
  and dying with a fire potion no longer costs you your armor.
- Monsters keep fighting when they turn from a dead player to a friend.
- Broken data in the chat can no longer keep the game from starting.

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
