// Runs several players against each other on a lossy channel: python3 build.py && node --test
const { test, mock } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const dist = path.join(__dirname, "../dist");
let defined;

globalThis.window = globalThis;
globalThis.log = { info() {}, debug() {}, error(message) { throw new Error(message); } };
globalThis.define = (deps, factory) => { defined = (factory || deps)(); };

const load = (file) => {
    vm.runInThisContext(fs.readFileSync(path.join(dist, file), "utf8"), file);
    return defined;
};
// In node, underscore prefers module.exports and thus needs none of these in scope
load("js/lib/underscore.min.js");
load("js/lib/class.js");
load("js/gametypes.js");
const Net = load("js/net.js");
const globals = Object.getOwnPropertyNames(globalThis);
const startServer = load("js/server.js");
const map = JSON.parse(fs.readFileSync(path.join(dist, "maps/world_server.json")));
const { HELLO, WELCOME, MOVE, CHAT, SPAWN, POPULATION } = Types.Messages;

mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1e12 });
const wait = (seconds) => { for(let i = 0; i < seconds * 50; i++) mock.timers.tick(20); };

function chat(loss) {
    const channels = new Set();
    let seed = 1;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;

    return function join(name, props = {}) {
        const channel = {
            setListener(callback) { this.listener = callback; },
            leave() { channels.delete(channel); },
            send(data) {
                assert(data.length <= 128000);
                if(!channels.has(channel)) return;
                for(const other of channels) {
                    if(other !== channel && random() >= loss) {
                        setTimeout(() => channels.has(other) && other.listener(data), 10 + random() * 100);
                    }
                }
            }
        };
        channels.add(channel);

        const player = { name, received: [], x: 0, y: 0, welcomes: 0, hidden: false, ...props };
        const net = player.net = new Net(
            { joinRealtimeChannel: () => channel },
            (state, elapsed) => startServer(structuredClone(map), state, elapsed),
            () => player.hidden
        );
        net.onMessage((message) => {
            if(message === "go") {
                net.send([HELLO, name, 21, 60, player.x, player.y, 0, 0]);
                return;
            }
            for(const m of Array.isArray(message[0]) ? message : [message]) {
                player.received.push(m);
                if(m[0] === WELCOME) {
                    player.welcomes++;
                    [, player.id, , player.x, player.y] = m;
                }
                if(m[0] === POPULATION) player.population = m[1];
            }
        });
        player.crash = () => { channels.delete(channel); clearInterval(net.ticker); };
        player.unplug = () => channels.delete(channel);
        player.plug = () => channels.add(channel);
        net.connect();
        return player;
    };
}

const hosts = (...players) => players.filter((p) => p.net.server).map((p) => p.name);
const heard = (player, text) => player.received.filter((m) => m[0] === CHAT && m[2] === text).length;

for(const loss of [0, 0.2]) {
    test(`multiplayer with ${loss * 100}% packet loss`, () => {
        const join = chat(loss);
        const a = join("alice");
        wait(6);
        assert.deepEqual(hosts(a), ["alice"]);
        assert.equal(a.welcomes, 1);

        const b = join("bob"), c = join("carol");
        wait(15);
        assert.deepEqual(hosts(a, b, c), ["alice"]);
        for(const p of [a, b, c]) {
            assert.equal(p.population, 3);
            assert.equal(p.welcomes, 1);
        }

        // Everything arrives exactly once and in order. Chat reaches the nearby zones only,
        // so bob talks and listens to themselves.
        for(let i = 0; i < 50; i++) {
            b.net.send([CHAT, "message " + i]);
            wait(0.1);
        }
        wait(15);
        assert.deepEqual(b.received.filter((m) => m[0] === CHAT && m[1] === b.id).map((m) => m[2]),
            Array.from({ length: 50 }, (_, i) => "message " + i));
        for(const link of [b.net.uplink, ..._.pluck(_.values(a.net.server.peers), "link")]) {
            assert(link.unacked.length < 30);
        }

        // The host closes the app: the world goes on, players stay where they are
        const position = [c.x, c.y];
        a.net.leave();
        a.crash();
        if(!loss) {
            wait(1);
            assert.deepEqual(hosts(b, c), ["bob"]);
        }
        wait(15);
        assert.equal(hosts(b, c).length, 1);
        assert.equal(b.population, 2);
        assert.equal(c.population, 2);
        assert.deepEqual([c.x, c.y], position);

        // The host vanishes without a word
        const [host, other] = b.net.server ? [b, c] : [c, b];
        host.crash();
        wait(25);
        assert.deepEqual(hosts(other), [other.name]);
        assert.equal(other.population, 1);
        other.crash();
    });
}

test("two groups that were apart merge into the older world", () => {
    const join = chat(0);
    const a = join("alice");
    a.unplug();
    wait(6);
    const b = join("bob"), c = join("carol");
    wait(20);
    assert.equal(hosts(a, b, c).length, 2);
    a.plug();
    wait(8);
    assert.deepEqual(hosts(a, b, c), ["alice"]);
    for(const p of [a, b, c]) {
        assert.equal(p.population, 3);
        p.crash();
    }
});

test("a host in the background hands the world over", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    a.hidden = true;
    wait(3);
    assert.deepEqual(hosts(a), ["alice"], "nobody else is there");
    const b = join("bob");
    wait(10);
    assert.deepEqual(hosts(a, b), ["bob"]);
    assert.equal(a.population, 2);
    a.crash();
    b.crash();
});

const { WHO, LIST, HIT, KILL } = Types.Messages;
const last = (player, type) => player.received.filter((m) => m[0] === type).pop();
const isThere = (player, id) => {
    player.received = [];
    player.net.send([WHO, id]);
    wait(1);
    return last(player, SPAWN);
};

for(const crash of [false, true]) {
    test(`the world survives a host that ${crash ? "crashes" : "leaves"}`, () => {
        const join = chat(0);
        const a = join("alice");
        wait(6);
        const b = join("bob");
        wait(6);

        a.net.send([WHO, ...a.received.find((m) => m[0] === LIST).slice(1)]);
        wait(1);
        const mobs = new Set(a.received.filter((m) => m[0] === SPAWN && Types.isMob(m[2])).map((m) => m[1]));
        const [spared, ...killed] = mobs;
        for(const id of killed) {
            for(let i = 0; i < 100 && !last(a, KILL); i++) {
                a.net.send([HIT, id]);
                wait(0.1);
            }
            assert(last(a, KILL));
            a.received = a.received.filter((m) => m[0] !== KILL);
        }
        const server = a.net.server.world, before = server.save();
        assert.deepEqual(before.taken.map((t) => t[0]).sort(), killed.sort());
        if(crash) wait(6); // the next copy has to be sent

        const items = server.save().items;
        crash ? a.crash() : (a.net.leave(), a.crash());
        wait(crash ? 12 : 1);
        assert.deepEqual(hosts(b), ["bob"]);

        const after = b.net.server.world.save();
        assert.deepEqual(after.taken.map((t) => t[0]).sort(), killed.sort());
        assert.equal(after.itemCount, before.itemCount);
        if(!crash) assert.deepEqual(after.items.map((i) => i[0]), items.map((i) => i[0]));
        assert.equal(isThere(b, spared)[1], spared);

        wait(32);
        assert.deepEqual(b.net.server.world.save().taken, [], "mobs respawn on time");
        assert.deepEqual(b.net.server.world.save().items, [], "dropped items disappear");
        b.crash();
    });
}

test("a broken copy of the world leads to a new one", () => {
    const errors = [], error = log.error;
    log.error = (message) => errors.push(message);
    for(const state of [{}, [], "x", 5, { mobs: [["constructor", 40, 210, 40, 210, 5, 0]] }, { mobs: [[1, 2]] },
            { taken: [[1, 1]], cleared: [], itemCount: 0 }, { cleared: [], itemCount: 0, items: [[50, 35, 40, 210, 9000, 0, []]] },
            { cleared: [], itemCount: 1e300 }, { cleared: [], itemCount: 1, items: [null] }]) {
        const world = startServer(structuredClone(map), state, 0);
        assert.deepEqual(world.save().taken, []);
        world.stop();
    }
    assert.equal(errors.length, 10);
    log.error = error;
});

test("a dead mob stays away until it respawns", () => {
    const world = startServer(structuredClone(map));
    const [a, b] = [0, 1].map((i) => {
        const player = { received: [] };
        player.connection = world.connect((m) => m !== "go" && player.received.push(...(Array.isArray(m[0]) ? m : [m])));
        player.connection.receive([HELLO, "p" + i, 21, 60, 40, 212, 0, 0]);
        return player;
    });
    wait(1);
    b.connection.receive([WHO, ...last(b, LIST).slice(1)]);
    wait(1);
    const id = b.received.find((m) => m[0] === SPAWN && Types.isMob(m[2]))[1];
    a.connection.receive([HIT, id]);
    wait(0.1);
    a.connection.receive([Types.Messages.TELEPORT, 157, 142]); // the mob forgets a, but not the other way around
    wait(0.1);
    while(!last(b, KILL)) {
        b.connection.receive([HIT, id]);
        wait(0.1);
    }
    b.received = [];
    a.connection.close();
    const spawned = () => b.received.some((m) => m[0] === SPAWN && m[1] === id);
    wait(28);
    assert(!spawned());
    wait(3);
    assert(spawned());
    world.stop();
});

test("moving with a mob in pursuit works", () => {
    const a = chat(0)("alice");
    wait(6);
    a.net.send([Types.Messages.WHO, ...a.received.find((m) => m[0] === Types.Messages.LIST).slice(1)]);
    wait(1);
    const mob = a.received.find((m) => m[0] === SPAWN && Types.isMob(m[2]));
    a.net.send([Types.Messages.AGGRO, mob[1]]);
    wait(1);
    assert(a.received.some((m) => m[0] === Types.Messages.ATTACK && m[1] === mob[1]));
    a.net.send([MOVE, a.x, a.y]); // errors are logged, which throws here
    wait(1);
    a.crash();
});

test("a slowed down background page stays connected", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    const b = join("bob", { hidden: true });
    wait(6);
    clearInterval(b.net.ticker);
    b.net.ticker = setInterval(() => b.net.tick(), 60000);
    wait(150);
    assert.equal(b.welcomes, 1);
    a.crash();
    b.crash();
});

test("players who leave or crash are gone", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    const b = join("bob"), c = join("carol");
    wait(6);
    b.net.leave();
    b.crash();
    wait(1);
    assert.equal(a.population, 2);
    c.crash();
    wait(12);
    assert.equal(a.population, 1);
    a.crash();
});

test("a host that was suspended joins the others", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    const b = join("bob");
    wait(6);
    clearInterval(a.net.ticker);
    a.unplug();
    wait(30);
    a.plug();
    a.net.ticker = setInterval(() => a.net.tick(), 1000);
    wait(5);
    assert.deepEqual(hosts(a, b), ["bob"]);
    assert.equal(b.population, 2);
    a.crash();
    b.crash();
});

test("packets with a dangerous id are ignored", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    a.net.receive(new TextEncoder().encode(JSON.stringify({ t: "C", to: a.net.id }).replace("{", '{"id":"__proto__",')));
    assert.equal({}.hidden, undefined);
    a.crash();
});

test("invalid messages get a player disconnected, not the others", () => {
    const join = chat(0);
    const a = join("alice");
    wait(6);
    const b = join("bob");
    wait(6);
    log.error = () => {};
    b.net.send([MOVE, "x", { y: 1 }]);
    b.net.send([999]);
    wait(6);
    assert.deepEqual(hosts(a, b), ["alice"]);
    assert.equal(b.welcomes, 2);
    assert.equal(a.population, 2);
    a.crash();
    b.crash();
});

test("the server bundle leaves the client's globals alone", () => {
    assert.deepEqual(Object.getOwnPropertyNames(globalThis).filter((name) => !globals.includes(name)), []);
});
