
module.exports = Item = Entity.extend({
    init: function(id, kind, x, y) {
        this._super(id, "item", kind, x, y);
        this.isStatic = false;
        this.isFromChest = false;
    },
    
    handleDespawn: function(params) {
        var self = this;
        
        this.despawnAt = Date.now() + params.beforeBlinkDelay + params.blinkingDuration;
        this.blinkTimeout = setTimeout(function() {
            params.blinkCallback();
            self.despawnTimeout = setTimeout(params.despawnCallback, params.blinkingDuration);
        }, params.beforeBlinkDelay);
    },
    
    destroy: function() {
        if(this.blinkTimeout) {
            clearTimeout(this.blinkTimeout);
        }
        if(this.despawnTimeout) {
            clearTimeout(this.despawnTimeout);
        }
        
        if(this.isStatic) {
            this.scheduleRespawn(this.respawnDelay || 30000);
            this.respawnDelay = null;
        }
    },
    
    scheduleRespawn: function(delay) {
        var self = this;
        this.respawnAt = Date.now() + delay;
        setTimeout(function() {
            if(self.respawn_callback) {
                self.respawn_callback();
            }
        }, delay);
    },
    
    onRespawn: function(callback) {
        this.respawn_callback = callback;
    }
});