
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
                
                if(!payload || !payload.addr) {
                    return; // must not keep the app from starting
                }
                self.heroes[payload.addr] = true;
                if(payload.addr !== self.webxdc.selfAddr) {
                    return;
                }
                if(!loaded) {
                    _.extend(self.data, payload.data);
                } else if(payload.device !== self.device) {
                    // The user is playing on another device. Saving what we have here would
                    // overwrite that progress, so start over with the data from there.
                    // ponytail: loses up to a minute of kill counts, merge the data if that matters
                    self.changed = {};
                    window.location.reload();
                }
            }, 0)).then(function() {
                loaded = true;
                callback();
            });
        },
    
        resetData: function() {
            this.data = {
                hasAlreadyPlayed: false,
                player: {
                    name: "",
                    weapon: "",
                    armor: "",
                    image: ""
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
            var data = _.isEmpty(this.changed) ? null : { hasAlreadyPlayed: this.data.hasAlreadyPlayed },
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
            this.resetData();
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
