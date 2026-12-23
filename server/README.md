BrowserQuest server documentation
=================================

The game server runs in the page of one of the players, there is nothing to deploy. `build.py` bundles `js/` into a single client module.

`js/main.js` exports `startServer(mapData, state, elapsed)`, which returns a world. To continue the world of another host, pass what its `save()` returned as `state`, and the milliseconds since then as `elapsed`.

- `connect(send)` adds a player and returns a connection, whose `receive(message)` takes the messages from the player's client. `send` is called with the messages for it. `close()` removes the player. `closed_callback`, if set, is called whenever the connection ends, also when the server drops a player who sent an invalid message.
- `save()` returns a copy of the world without the players, as plain JSON data.
- `stop()` ends the world.

See `client/js/net.js` for the part that uses it, and `test/net.test.js` for an example.
