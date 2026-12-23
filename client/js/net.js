
/**
 * Multiplayer transport, replacing the WebSocket connection to a central server.
 *
 * Everyone who has the app open shares one webxdc realtime channel. One of the
 * players, the host, runs the game server (server/js) in their page and announces
 * it with a beacon every second; the others exchange game messages with the host.
 *
 * - No beacon heard: a player starts hosting. This also covers playing alone and
 *   messengers without realtime channels.
 * - Two hosts find each other: the one that has been hosting for longer wins, the
 *   other one stops and joins it together with its players.
 * - The host leaves, or its app goes to the background: another player takes over
 *   and continues the world from the last copy that the host has sent.
 *
 * Whenever a player is connected to a (new) world, "go" is delivered, as the
 * original server did after accepting a WebSocket. The game answers with HELLO.
 *
 * The channel is a broadcast one and may lose, duplicate or reorder data, hence
 * the Link class, which gives every player an ordered and complete message stream.
 *
 * Packets (JSON):
 *   beacon   {t:"H", id, since, peers:{peerId:[session, ack]}}
 *   to host  {t:"C", id, to, n:session, ack, join, hidden, m:[[seq, message]...]}
 *   to peers {t:"S", id, m:{peerId:[session, [[seq, message]...]]}}
 *   goodbye  {t:"B", id, since, next:peerId of the new host, world}
 *   world    {t:"W", id, world}   what the next host needs, see save() in server/js/worldserver.js
 */
define(function() {

    var TICK = 1000,             // beacon and keepalive interval
        RESEND_AFTER = 2500,     // has to be longer than TICK, as acks are only sent that often
        HOST_TIMEOUT = 5000,     // without a beacon for this long, the host is gone
        PEER_TIMEOUT = 10000,    // same for the other players
        DISCOVERY_TIME = 4000,   // how long to look for a host after joining the channel
        WORLD_INTERVAL = 5000,   // how often the host sends a copy of the world
        ELECTION_STEP = 1500,    // players take over one after the other, this far apart
        MAX_PACKET = 100000;     // the channel drops anything above 128000 bytes

    /**
     * One direction each of an ordered, reliable message stream.
     * ponytail: a lost packet stalls the stream for up to RESEND_AFTER, add
     * negative acks if losses turn out to be common in practice.
     */
    var Link = Class.extend({
        init: function(transmit, deliver) {
            this.transmit = transmit;
            this.deliver = deliver;
            this.unacked = [];
            this.early = {};
            this.nextOut = 0;
            this.nextIn = 0;
            this.closed = false;
        },

        send: function(message) {
            var entry = { seq: this.nextOut++, message: message, time: Date.now() };

            this.unacked.push(entry);
            this.transmit([entry.seq, message]);
        },

        receive: function(items) {
            for(var i = 0; i < items.length; i++) {
                if(items[i][0] >= this.nextIn) {
                    this.early[items[i][0]] = items[i][1];
                }
            }
            while(!this.closed && this.nextIn in this.early) {
                var message = this.early[this.nextIn];

                delete this.early[this.nextIn];
                this.nextIn++;
                this.deliver(message);
            }
        },

        acknowledge: function(ack) {
            while(this.unacked.length && this.unacked[0].seq < ack) {
                this.unacked.shift();
            }
        },

        resend: function() {
            var now = Date.now();

            for(var i = 0; i < this.unacked.length; i++) {
                if(now - this.unacked[i].time > RESEND_AFTER) {
                    this.unacked[i].time = now;
                    this.transmit([this.unacked[i].seq, this.unacked[i].message]);
                }
            }
        }
    });

    /**
     * @param {Object} webxdc The webxdc API
     * @param {Function} startWorld Returns a new game server, see server/js/main.js. Takes the
     *   state of the world to continue, if any, and how many milliseconds ago it was saved
     * @param {Function} isHidden Whether this page is in the background
     */
    var Net = Class.extend({
        init: function(webxdc, startWorld, isHidden) {
            // Not selfAddr, which is the same on all devices of a user. The letter
            // keeps object keys in insertion order, which the election relies on.
            this.id = "p" + Math.random().toString(36).slice(2, 12);
            this.startWorld = startWorld;
            this.isHidden = isHidden;

            this.playing = false;
            this.host = null;       // {id, since, peers, seen}
            this.server = null;     // {world, since, peers} if this peer is the host
            this.uplink = null;     // connection to the host
            this.session = 0;
            this.world = null;      // {state, at}, the latest copy of the world
            this.retired = {};      // hosts that said goodbye, and when they had started
            this.outbox = null;
            this.message_callback = null;

            this.channel = null;
            if(webxdc && webxdc.joinRealtimeChannel) {
                try {
                    this.channel = webxdc.joinRealtimeChannel();
                    this.channel.setListener(this.receive.bind(this));
                } catch(e) {
                    log.error("Could not join the realtime channel: " + e);
                    this.channel = null;
                }
            }
            this.electAt = Date.now() + (this.channel ? DISCOVERY_TIME : 0);
            this.lastTick = Date.now();
            this.ticker = setInterval(this.tick.bind(this), TICK);
        },

        onMessage: function(callback) {
            this.message_callback = callback;
        },

        /**
         * Joins the world as a player. Until then, this peer only listens for a host.
         */
        connect: function() {
            this.playing = true;
            if(this.host) {
                this.join();
            } else {
                this.tick();
            }
        },

        /**
         * Sends a game message to the server. Messages are dropped while not connected:
         * they are about the previous world, and the game starts over with HELLO after "go".
         */
        send: function(message) {
            if(this.uplink && this.uplink.open) {
                this.uplink.send(message);
            }
        },

        // ---- Packets ----

        broadcast: function(packet) {
            if(this.channel) {
                packet.id = this.id;
                this.channel.send(new TextEncoder().encode(JSON.stringify(packet)));
            }
        },

        /**
         * Collects everything that is sent at the same time into one packet.
         */
        queue: function(peerId, item) {
            var self = this;

            if(!this.outbox) {
                this.outbox = {};
                setTimeout(function() { self.flush(); }, 0);
            }
            (this.outbox[peerId] = this.outbox[peerId] || []).push(item);
        },

        flush: function() {
            var outbox = this.outbox,
                batch = {},
                size = 0,
                self = this;

            this.outbox = null;
            if(!outbox) {
                return;
            }
            if(!this.server) {
                if(this.host && outbox[this.host.id]) {
                    this.sendToHost(outbox[this.host.id]);
                }
                return;
            }
            _.each(outbox, function(items, peerId) {
                var peer = self.server && self.server.peers[peerId],
                    length = JSON.stringify(items).length * 3; // worst case for UTF-8

                if(peer) {
                    if(size && size + length > MAX_PACKET) {
                        self.broadcast({ t: "S", m: batch });
                        batch = {};
                        size = 0;
                    }
                    batch[peerId] = [peer.session, items];
                    size += length;
                }
            });
            if(size) {
                this.broadcast({ t: "S", m: batch });
            }
        },

        sendToHost: function(items) {
            this.broadcast({
                t: "C",
                to: this.host.id,
                n: this.session,
                ack: this.uplink.nextIn,
                join: this.uplink.nextIn === 0,
                hidden: this.isHidden(),
                m: items
            });
        },

        receive: function(data) {
            var packet;

            if(Date.now() - this.lastTick > 2 * TICK) {
                this.tick(); // timers of background pages are slowed down, incoming packets are not
            }
            try {
                packet = JSON.parse(new TextDecoder().decode(data));
                if(packet.id === this.id || !/^p[a-z0-9]+$/.test(packet.id)) { // it is used as a key
                    return;
                }
                switch(packet.t) {
                    case "H": this.receiveBeacon(packet); break;
                    case "C": this.receiveFromPeer(packet); break;
                    case "S": this.receiveFromHost(packet); break;
                    case "B": this.receiveGoodbye(packet); break;
                    case "W": this.receiveWorld(packet); break;
                }
            } catch(e) {
                log.error("Error while handling a packet: " + (e.stack || e));
            }
        },

        // ---- Finding a host ----

        /**
         * Everyone has to come to the same result here, so only compare what is in
         * the beacons. The clocks of two devices can differ, but that does no harm.
         */
        isBetterHost: function(a, b) {
            return a.since < b.since || (a.since === b.since && a.id < b.id);
        },

        receiveBeacon: function(packet) {
            var beacon = { id: packet.id, since: packet.since, peers: packet.peers, seen: Date.now() },
                mine;

            if(this.retired[beacon.id] >= beacon.since) {
                return;
            }
            if(this.server) {
                if(this.isBetterHost(beacon, this.host)) {
                    log.info("Joining the older world of " + beacon.id);
                    this.stopServer(); // our players hear the same beacon and follow
                    this.adopt(beacon);
                }
            } else if(this.host && this.host.id === beacon.id) {
                this.host = beacon;
                if(this.uplink) {
                    mine = beacon.peers[this.id];
                    if(mine && mine[0] === this.session) {
                        this.uplink.acknowledge(mine[1]);
                    } else if(this.uplink.nextIn > 0) {
                        log.info("The host has dropped us, joining again");
                        this.join();
                    }
                }
            } else if(!this.host || this.isBetterHost(beacon, this.host)) {
                this.adopt(beacon);
            }
        },

        receiveGoodbye: function(packet) {
            if(this.server) {
                this.dropPeer(packet.id);
            } else if(this.host && this.host.id === packet.id) {
                this.retired[packet.id] = packet.since;
                this.receiveWorld(packet);
                this.loseHost(packet.next);
            }
        },

        receiveWorld: function(packet) {
            if(!this.server && this.host && this.host.id === packet.id && packet.world) {
                this.world = { state: packet.world, at: Date.now() };
            }
        },

        adopt: function(host) {
            this.host = host;
            if(this.playing) {
                this.join();
            }
        },

        /**
         * Opens a new session with the current host.
         */
        join: function() {
            var self = this,
                hostId = this.host.id;

            this.closeUplink();
            this.session++;
            this.uplink = new Link(function(item) {
                self.queue(hostId, item);
            }, this.deliver.bind(this));
            this.sendToHost([]);
        },

        deliver: function(message) {
            this.uplink.open = true;
            this.message_callback(message);
        },

        closeUplink: function() {
            if(this.uplink) {
                this.uplink.closed = true;
                this.uplink = null;
            }
            this.outbox = null;
        },

        /**
         * @param {String} [next] The peer that has been asked to take over
         */
        loseHost: function(next) {
            var candidates = _.without(_.keys(this.host.peers || {}), next),
                rank = _.indexOf(candidates, this.id);

            log.info("Lost the host " + this.host.id);
            if(rank < 0) {
                rank = candidates.length;
            }
            rank = Math.min(rank, 10);
            this.host = null;
            this.closeUplink();
            this.electAt = Date.now() + (rank + (next ? 2 : 0)) * ELECTION_STEP;
            if(this.playing) {
                if(next === this.id) {
                    this.startServer();
                } else {
                    this.tick();
                }
            }
        },

        // ---- Being the host ----

        startServer: function() {
            var self = this,
                since = Date.now(),
                connection;

            log.info("Hosting the world");
            this.closeUplink();
            this.host = { id: this.id, since: since, peers: {}, seen: since };
            this.server = {
                world: this.world ? this.startWorld(this.world.state, since - this.world.at) : this.startWorld(),
                peers: {}
            };

            // The host's own player: same interface as Link, without the network.
            // Copying messages keeps client and server from sharing (and changing) arrays.
            var uplink = this.uplink = {
                closed: false,
                send: function(message) {
                    message = JSON.stringify(message);
                    setTimeout(function() {
                        if(!uplink.closed) {
                            connection.receive(JSON.parse(message));
                        }
                    }, 0);
                }
            };
            connection = this.server.world.connect(function(message) {
                message = JSON.stringify(message);
                setTimeout(function() {
                    if(!uplink.closed) {
                        self.deliver(JSON.parse(message));
                    }
                }, 0);
            });
            connection.closed_callback = function() {
                // Only happens after an invalid message. Start over with a new connection.
                if(self.server && self.uplink === uplink) {
                    self.handOver(null);
                }
            };
            this.sendBeacon();
        },

        stopServer: function() {
            this.server.world.stop();
            _.each(this.server.peers, function(peer) { peer.link.closed = true; });
            this.server = null;
            this.closeUplink();
        },

        sendWorld: function() {
            this.world = { state: this.server.world.save(), at: Date.now() };
            if(!_.isEmpty(this.server.peers)) {
                this.broadcast({ t: "W", world: this.world.state });
            }
        },

        sendBeacon: function() {
            var peers = {};

            _.each(this.server.peers, function(peer, id) {
                peers[id] = [peer.session, peer.link.nextIn];
            });
            this.host.peers = peers;
            this.broadcast({ t: "H", since: this.host.since, peers: peers });
        },

        receiveFromPeer: function(packet) {
            var peer;

            if(!this.server || packet.to !== this.id) {
                return;
            }
            peer = this.server.peers[packet.id];
            if(packet.join && (!peer || packet.n > peer.session)) {
                peer = this.addPeer(packet.id, packet.n);
            }
            if(peer && packet.n === peer.session) {
                peer.seen = Date.now();
                peer.hidden = packet.hidden;
                peer.link.acknowledge(packet.ack);
                peer.link.receive(packet.m);
                this.yieldIfHidden();
            }
        },

        receiveFromHost: function(packet) {
            var mine = packet.m[this.id];

            if(mine && this.uplink && !this.server && this.host.id === packet.id && mine[0] === this.session) {
                this.host.seen = Date.now();
                this.uplink.receive(mine[1]);
            }
        },

        addPeer: function(id, session) {
            var self = this,
                peer = { session: session, seen: Date.now(), hidden: false },
                connection;

            this.dropPeer(id);
            peer.link = new Link(function(item) {
                self.queue(id, item);
            }, function(message) {
                connection.receive(message);
            });
            this.server.peers[id] = peer;
            connection = peer.connection = this.server.world.connect(function(message) {
                if(!peer.link.closed) {
                    peer.link.send(message);
                }
            });
            connection.closed_callback = function() {
                // The beacons no longer mention this peer, which makes it join again.
                peer.link.closed = true;
                if(self.server && self.server.peers[id] === peer) {
                    delete self.server.peers[id];
                }
            };
            return peer;
        },

        dropPeer: function(id) {
            if(this.server.peers[id]) {
                this.server.peers[id].connection.close();
            }
            if(this.outbox) {
                delete this.outbox[id];
            }
        },

        /**
         * Browsers slow down or stop pages in the background, so a hidden host
         * passes the world on to someone who is looking at the game.
         */
        yieldIfHidden: function() {
            var next;

            if(this.server && this.isHidden()) {
                next = _.detect(_.keys(this.server.peers), function(id) {
                    return !this.server.peers[id].hidden;
                }, this);
                if(next) {
                    this.handOver(next);
                }
            }
        },

        handOver: function(next) {
            this.retired[this.id] = this.host.since;
            this.world = { state: this.server.world.save(), at: Date.now() };
            this.broadcast({ t: "B", next: next, since: this.host.since, world: this.world.state });
            this.stopServer();
            this.loseHost(next);
        },

        /**
         * The page is about to be closed.
         */
        leave: function() {
            var peers;

            if(this.server) {
                peers = this.server.peers;
                this.playing = false;
                this.handOver(_.detect(_.keys(peers), function(id) { return !peers[id].hidden; }) || null);
            } else {
                this.playing = false;
                this.broadcast({ t: "B" });
                this.host = null;
                this.closeUplink();
            }
            if(this.channel) {
                this.channel.leave(); // a reloaded page could not join again otherwise
                this.channel = null;
            }
        },

        // ---- Timer ----

        tick: function() {
            var now = Date.now(),
                wasSuspended = now - this.lastTick > HOST_TIMEOUT,
                self = this;

            if(wasSuspended && this.host) {
                // We could not have noticed any beacon, and the others have most likely moved on.
                // Giving up seniority, also if we are the host ourselves, makes us join them.
                this.host.seen = now;
                this.host.since = now;
            }
            if(this.server) {
                _.each(this.server.peers, function(peer, id) {
                    if(now - peer.seen > PEER_TIMEOUT) {
                        self.dropPeer(id);
                    } else {
                        peer.link.resend();
                    }
                });
                this.sendBeacon();
                if(!this.world || now - this.world.at >= WORLD_INTERVAL) {
                    this.sendWorld();
                }
                this.yieldIfHidden();
            } else if(this.host && now - this.host.seen > HOST_TIMEOUT) {
                this.lastTick = now;
                this.loseHost();
            } else if(this.playing && this.host) {
                this.uplink.resend();
                this.sendToHost([]);
            } else if(this.playing && now >= this.electAt + (this.isHidden() ? PEER_TIMEOUT : 0)) {
                this.startServer();
            }
            this.lastTick = now;
        }
    });

    return Net;
});
