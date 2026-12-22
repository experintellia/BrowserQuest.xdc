
define(['area'], function(Area) {

    // The music of the original game is not part of its repository, but its areas are still
    // used to find out where the player is.
    var AudioManager = Class.extend({
        init: function(game) {
            var self = this;
        
            this.enabled = true;
            this.sounds = {};
            this.game = game;
            this.areas = [];
            
            _.each(["loot", "hit1", "hit2", "hurt", "heal", "chat", "revive", "death", "firefox", "achievement", "kill1", "kill2",
                    "noloot", "teleport", "chest", "npc", "npc-end"], function(name) {
                self.sounds[name] = _.map(_.range(2), function() { // allows for a sound to overlap itself; Android has a limit of 40 players
                    var sound = new Audio("audio/sounds/" + name + ".mp3");
                    
                    sound.preload = "auto";
                    return sound;
                });
            });
        },
    
        toggle: function() {
            this.enabled = !this.enabled;
        },
    
        playSound: function(name) {
            var sound = this.enabled && _.detect(this.sounds[name], function(sound) {
                return sound.ended || sound.paused;
            });
            
            if(sound) {
                sound.currentTime = 0;
                sound.play().catch(function(e) {
                    log.debug("Could not play " + name + ": " + e); // e.g. not allowed yet, or unsupported
                });
            }
        },
    
        addArea: function(x, y, width, height, musicName) {
            var area = new Area(x, y, width, height);
            area.musicName = musicName;
            this.areas.push(area);
        },
    
        getSurroundingMusic: function(entity) {
            var music = null,
                area = _.detect(this.areas, function(area) {
                    return area.contains(entity);
                });
        
            if(area) {
                music = { name: area.musicName };
            }
            return music;
        }
    });
    
    return AudioManager;
});
