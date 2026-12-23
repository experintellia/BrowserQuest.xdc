
/**
 * Keeps the character and the achievements in the chat, as webxdc status updates.
 * They survive restarts and are the same on all devices of the user.
 *
 * Updates stay in the chat forever, so they are sent sparingly: soon after new
 * equipment or achievements, but only once in a while for the kill and damage counters.
 */
define(function() {

    var COUNTER_DELAY = 60000;

    var Storage = Class.extend({
        init: function(webxdc) {
            this.webxdc = webxdc;
            this.device = Math.random().toString(36).slice(2); // a number could get rounded on its way
            this.changed = {};
            this.saveAt = Infinity;
            this.heroes = {};
            this.resetData();
        },
        
        /**
         * @param {Function} callback Called once the saved data has been read
         */
        load: function(callback) {
            var self = this,
                loaded = false;
            
            Promise.resolve(this.webxdc.setUpdateListener(function(update) {
                var payload = update.payload;
                
                if(!payload || typeof payload.addr !== "string") {
                    return; // must not keep the app from starting
                }
                self.heroes[payload.addr] = true;
                if(payload.addr !== self.webxdc.selfAddr) {
                    return;
                }
                if(!loaded) {
                    self.merge(payload.data);
                } else if(payload.device !== self.device) {
                    var before = self.getHero();
                    
                    self.merge(payload.data);
                    if(self.getHero() !== before) {
                        // The user has achieved something on another device: continue with that
                        self.flush();
                        window.location.reload();
                    }
                }
            }, 0)).then(function() {
                loaded = true;
                callback();
            });
        },
    
        /**
         * Adds saved data to what we have. Updates of the user's other devices may arrive late, and
         * others in the chat can send anything, so this neither relies on the order nor on the content.
         * Equipment and counters only ever get better, until the user starts over with a new hero.
         */
        merge: function(data) {
            var number = data && _.isNumber(data.hero) ? data.hero : 0,
                saved = data && data.player,
                savedAchievements = data && data.achievements,
                player, achievements,
                getRank = function(ranks, name) {
                    return _.isString(name) ? _.indexOf(ranks, Types.getKindFromString(name)) : -1;
                };
            
            if(number > this.data.hero) {
                this.changed = {};
                this.resetData(number);
            } else if(number < this.data.hero) {
                return;
            }
            player = this.data.player;
            achievements = this.data.achievements;
            if(saved && _.isString(saved.name) && saved.name) {
                this.data.hasAlreadyPlayed = true;
                player.name = saved.name.slice(0, 15);
                _.each({ weapon: Types.rankedWeapons, armor: Types.rankedArmors }, function(ranks, type) {
                    if(getRank(ranks, saved[type]) > getRank(ranks, player[type])) {
                        player[type] = saved[type];
                        player.image = "";
                    }
                });
                if(_.isString(saved.image) && saved.weapon === player.weapon && saved.armor === player.armor) {
                    player.image = saved.image;
                }
            }
            if(savedAchievements) {
                _.each(achievements, function(value, key) {
                    var other = savedAchievements[key];
                    
                    if(key === "unlocked") {
                        achievements.unlocked = _.union(value, _.isArray(other) ? _.filter(other, _.isNumber) : []);
                    } else if(_.isNumber(other)) {
                        achievements[key] = Math.max(value, other);
                    }
                });
            }
        },
        
        getHero: function() {
            var player = this.data.player;
            
            return [this.data.hero, player.name, player.weapon, player.armor, this.getAchievementCount()].join();
        },
    
        /**
         * @param {Number} [hero] How many times the user has started over
         */
        resetData: function(hero) {
            this.data = {
                hero: hero || 0,
                hasAlreadyPlayed: false,
                player: {
                    name: "",
                    weapon: "sword1",
                    armor: "clotharmor",
                    image: "" // drawn when the game starts if there is none that fits
                },
                achievements: {
                    unlocked: [],
                    ratCount: 0,
                    skeletonCount: 0,
                    totalKills: 0,
                    totalDmg: 0,
                    totalRevives: 0
                }
            };
        },
        
        /**
         * @param {String} key The part of the data that has changed
         * @param {Number} [delay] How long this may take to be saved, in milliseconds
         */
        save: function(key, delay) {
            var at = Date.now() + (delay || this.webxdc.sendUpdateInterval || 10000);
            
            this.changed[key] = true;
            if(at < this.saveAt) {
                this.saveAt = at;
                clearTimeout(this.saveTimeout);
                this.saveTimeout = setTimeout(this.flush.bind(this), at - Date.now());
            }
        },
        
        /**
         * Saves pending changes right now.
         */
        flush: function() {
            var data = _.isEmpty(this.changed) ? null : { hero: this.data.hero },
                update;
            
            clearTimeout(this.saveTimeout);
            this.saveAt = Infinity;
            if(data) {
                for(var key in this.changed) {
                    data[key] = this.data[key];
                }
                this.changed = {};
                update = { payload: { device: this.device, addr: this.webxdc.selfAddr, data: data } };
                if(this.isNewHero) {
                    this.isNewHero = false;
                    this.heroes[this.webxdc.selfAddr] = true;
                    update.info = this.data.player.name + " entered the world of BrowserQuest";
                    update.summary = _.size(this.heroes) + (_.size(this.heroes) === 1 ? " hero" : " heroes");
                }
                this.webxdc.sendUpdate(update, "");
            }
        },
    
        clear: function() {
            this.resetData(this.data.hero + 1);
            this.save("player");
            this.save("achievements");
        },
    
        // Player
    
        hasAlreadyPlayed: function() {
            return this.data.hasAlreadyPlayed;
        },
    
        initPlayer: function(name) {
            this.data.hasAlreadyPlayed = true;
            this.isNewHero = true;
            this.setPlayerName(name);
        },
        
        setPlayerName: function(name) {
            if(this.data.player.name !== name) {
                this.data.player.name = name;
                this.save("player");
            }
        },
    
        savePlayer: function(img, armor, weapon) {
            this.data.player.image = img;
            this.data.player.armor = armor;
            this.data.player.weapon = weapon;
            this.save("player");
        },
    
        /**
         * Saves a new weapon or armor. savePlayer() follows once it has stopped blinking, unless
         * the player dies or closes the app before.
         */
        saveItem: function(type, name) {
            this.data.player[type] = name;
            this.data.player.image = "";
            this.save("player", 3000); // so that it usually takes only one update
        },
    
        // Achievements
    
        hasUnlockedAchievement: function(id) {
            return _.include(this.data.achievements.unlocked, id);
        },
    
        unlockAchievement: function(id) {
            if(!this.hasUnlockedAchievement(id)) {
                this.data.achievements.unlocked.push(id);
                this.save("achievements");
                return true;
            }
            return false;
        },
    
        getAchievementCount: function() {
            return _.size(this.data.achievements.unlocked);
        },
    
        // Angry rats
        getRatCount: function() {
            return this.data.achievements.ratCount;
        },
    
        incrementRatCount: function() {
            if(this.data.achievements.ratCount < 10) {
                this.data.achievements.ratCount++;
                this.save("achievements", COUNTER_DELAY);
            }
        },
        
        // Skull Collector
        getSkeletonCount: function() {
            return this.data.achievements.skeletonCount;
        },

        incrementSkeletonCount: function() {
            if(this.data.achievements.skeletonCount < 10) {
                this.data.achievements.skeletonCount++;
                this.save("achievements", COUNTER_DELAY);
            }
        },
    
        // Meatshield
        getTotalDamageTaken: function() {
            return this.data.achievements.totalDmg;
        },
    
        addDamage: function(damage) {
            if(this.data.achievements.totalDmg < 5000) {
                this.data.achievements.totalDmg += damage;
                this.save("achievements", COUNTER_DELAY);
            }
        },
        
        // Hunter
        getTotalKills: function() {
            return this.data.achievements.totalKills;
        },

        incrementTotalKills: function() {
            if(this.data.achievements.totalKills < 50) {
                this.data.achievements.totalKills++;
                this.save("achievements", COUNTER_DELAY);
            }
        },
    
        // Still Alive
        getTotalRevives: function() {
            return this.data.achievements.totalRevives;
        },
    
        incrementRevives: function() {
            if(this.data.achievements.totalRevives < 5) {
                this.data.achievements.totalRevives++;
                this.save("achievements", COUNTER_DELAY);
            }
        }
    });
    
    return Storage;
});
