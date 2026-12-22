BrowserQuest server documentation
=================================

The game server runs in the page of one of the players, there is nothing to deploy. `build.py` bundles `js/` into a single client module.

`js/main.js` exports `startServer(mapData)`, which returns a world:

- `connect(send)` adds a player and returns a connection, whose `receive(message)` takes the messages from the player's client. `send` is called with the messages for it.
- `stop()` ends the world.

See `client/js/net.js` for the part that uses it, and `test/net.test.js` for an example.
