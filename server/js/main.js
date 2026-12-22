/**
 * Runs one BrowserQuest world inside the page of the peer that is currently
 * hosting (see client/js/net.js). Replaces the original Node.js entry point.
 */
var _ = require("underscore"),
    World = require("./worldserver"),
    Player = require("./player");

module.exports = function startServer(mapData) {
    var connections = {},
        // Never reuse an id: clients may still hold references to old ones.
        // The leading digit is what keeps ids apart from mobs, npcs and items.
        nextId = 0,
        world = new World("world", {
            getConnection: function(id) { return connections[id]; }
        });

    world.onPlayerAdded(function() { world.updatePopulation(); });
    world.onPlayerRemoved(function() { world.updatePopulation(); });
    world.run(mapData);

    return {
        /**
         * Adds a player. Messages for them are passed to `send`; the returned
         * object takes the messages coming from them.
         */
        connect: function(send) {
            var id = "5" + nextId++,
                connection = {
                    id: id,
                    send: send,
                    listen: function(callback) { this.listen_callback = callback; },
                    onClose: function(callback) { this.close_callback = callback; },
                    receive: function(message) {
                        // Messages come from other people's devices: a bad one must not take the world down.
                        try {
                            if(connections[id]) {
                                this.listen_callback(message);
                            }
                        } catch(e) {
                            log.error("Error while handling message " + message + ": " + e);
                        }
                    },
                    close: function(error) {
                        if(connections[id]) {
                            if(error) {
                                log.error("Closing connection " + id + ": " + error);
                            }
                            this.close_callback();
                            delete connections[id];
                            if(this.closed_callback) {
                                this.closed_callback();
                            }
                        }
                    }
                };

            connections[id] = connection;
            world.connect_callback(new Player(connection, world));
            return connection;
        },

        stop: function() {
            world.stop();
            connections = {};
        }
    };
};
