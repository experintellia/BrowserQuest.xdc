
define(['area'], function(Area) {
    
    var Map = Class.extend({
        init: function() {
            var self = this;
            
            this.isLoaded = false;
            this.data = [];
            this.tileset = new Image();
            this.tileset.src = 'img/1/tilesheet.png';
            
            Promise.all([
                this._loadJSON('maps/world_client.json'),
                this._loadJSON('maps/world_server.json'),
                this.tileset.decode()
            ]).then(function(results) {
                self._initMap(results[0]);
                self._generateCollisionGrid();
                self._generatePlateauGrid();
                self.serverMap = results[1]; // in case this player hosts the world
                self.isLoaded = true;
                self.ready_func();
            });
        },
        
        _loadJSON: function(filepath) {
            return fetch(filepath).then(function(response) {
                return response.json();
            });
        },

        _initMap: function(map) {
            this.width = map.width;
            this.height = map.height;
            this.tilesize = map.tilesize;
            this.data = map.data;
            this.blocking = map.blocking || [];
            this.plateau = map.plateau || [];
            this.musicAreas = map.musicAreas || [];
            this.collisions = map.collisions;
            this.high = map.high;
            this.animated = map.animated;
            
            this.doors = this._getDoors(map);
            this.checkpoints = this._getCheckpoints(map);
        },
    
        _getDoors: function(map) {
            var doors = {},
                self = this;

            _.each(map.doors, function(door) {
                var o;
                
                switch(door.to) {
                    case 'u': o = Types.Orientations.UP;
                        break;
                    case 'd': o = Types.Orientations.DOWN;
                        break;
                    case 'l': o = Types.Orientations.LEFT;
                        break;
                    case 'r': o = Types.Orientations.RIGHT;
                        break;
                    default : o = Types.Orientations.DOWN;
                }
                
                doors[self.GridPositionToTileIndex(door.x, door.y)] = {
                    x: door.tx,
                    y: door.ty,
                    orientation: o,
                    cameraX: door.tcx,
                    cameraY: door.tcy,
                    portal: door.p === 1,
                };
            });
        
            return doors;
        },

        ready: function(f) {
        	this.ready_func = f;
        },

        tileIndexToGridPosition: function(tileNum) {
            var x = 0,
                y = 0;
        
            var getX = function(num, w) {
                if(num == 0) {
                    return 0;
                }
                return (num % w == 0) ? w - 1 : (num % w) - 1;
            }
    
            tileNum -= 1;
            x = getX(tileNum + 1, this.width);
            y = Math.floor(tileNum / this.width);
    
            return { x: x, y: y };
        },

        GridPositionToTileIndex: function(x, y) {
            return (y * this.width) + x + 1;
        },

        isColliding: function(x, y) { 
            if(this.isOutOfBounds(x, y) || !this.grid) {
                return false;
            }
            return (this.grid[y][x] === 1);
        },
    
        isPlateau: function(x, y) { 
            if(this.isOutOfBounds(x, y) || !this.plateauGrid) {
                return false;
            }
            return (this.plateauGrid[y][x] === 1);
        },
        
        _generateCollisionGrid: function() {
            var self = this;

            this.grid = this._createGrid();

            _.each(this.collisions, function(tileIndex) {
                var pos = self.tileIndexToGridPosition(tileIndex+1);
                self.grid[pos.y][pos.x] = 1;
            });

            _.each(this.blocking, function(tileIndex) {
                var pos = self.tileIndexToGridPosition(tileIndex+1);
                if(self.grid[pos.y] !== undefined) {
                    self.grid[pos.y][pos.x] = 1;
                }
            });
            log.info("Collision grid generated.");
        },

        _generatePlateauGrid: function() {
            var self = this;

            this.plateauGrid = this._createGrid();
            _.each(this.plateau, function(tileIndex) {
                self.plateauGrid[Math.floor(tileIndex / self.width)][tileIndex % self.width] = 1;
            });
            log.info("Plateau grid generated.");
        },
        
        _createGrid: function() {
            var grid = [];
            
            for(var i = 0; i < this.height; i++) {
                grid[i] = [];
                for(var j = 0; j < this.width; j++) {
                    grid[i][j] = 0;
                }
            }
            return grid;
        },
    
        /**
         * Returns true if the given position is located within the dimensions of the map.
         *
         * @returns {Boolean} Whether the position is out of bounds.
         */
        isOutOfBounds: function(x, y) {
            return isInt(x) && isInt(y) && (x < 0 || x >= this.width || y < 0 || y >= this.height);
        },
    
        /**
         * Returns true if the given tile id is "high", i.e. above all entities.
         * Used by the renderer to know which tiles to draw after all the entities 
         * have been drawn.
         *
         * @param {Number} id The tile id in the tileset
         * @see Renderer.drawHighTiles
         */
        isHighTile: function(id) {
            return _.indexOf(this.high, id+1) >= 0;
        },
    
        /**
         * Returns true if the tile is animated. Used by the renderer.
         * @param {Number} id The tile id in the tileset
         */
        isAnimatedTile: function(id) {
            return id+1 in this.animated;
        },
    
        /**
         * 
         */
        getTileAnimationLength: function(id) {
            return this.animated[id+1].l;
        },
    
        /**
         * 
         */
        getTileAnimationDelay: function(id) {
            var animProperties = this.animated[id+1];
            if(animProperties.d) {
                return animProperties.d;
            } else {
                return 100;
            }
        },
    
        /**
         * Caves and houses are kept next to each other at the right of the map, each in one or more
         * screens of 28x12 tiles. Returns those screens one can walk to from the given position,
         * or null for the open country.
         */
        getRoom: function(x, y) {
            var self = this,
                isFree = function(x, y) { return !self.isOutOfBounds(x, y) && !self.isColliding(x, y); },
                start = this.getScreen(x, y),
                room = {},
                queue = [start];
            
            if(start[0] < 4) {
                return this.room = null;
            }
            if(this.room && start in this.room) {
                return this.room;
            }
            while(queue.length > 0) {
                var screen = queue.pop(),
                    left = screen[0] * 28 + 1,
                    top = screen[1] * 12 + 1;
                
                if(screen in room || screen[0] < 4) {
                    continue;
                }
                room[screen] = true;
                for(var i = 0; i < 28; i += 1) {
                    if(isFree(left + i, top) && isFree(left + i, top - 1)) {
                        queue.push([screen[0], screen[1] - 1]);
                    }
                    if(isFree(left + i, top + 11) && isFree(left + i, top + 12)) {
                        queue.push([screen[0], screen[1] + 1]);
                    }
                }
                for(var j = 0; j < 12; j += 1) {
                    if(isFree(left, top + j) && isFree(left - 1, top + j)) {
                        queue.push([screen[0] - 1, screen[1]]);
                    }
                    if(isFree(left + 27, top + j) && isFree(left + 28, top + j)) {
                        queue.push([screen[0] + 1, screen[1]]);
                    }
                }
            }
            this.room = room;
            return room;
        },
    
        getScreen: function(x, y) {
            return [Math.floor((x - 1) / 28), Math.floor((y - 1) / 12)];
        },
    
        isDoor: function(x, y) {
            return this.doors[this.GridPositionToTileIndex(x, y)] !== undefined;
        },
    
        getDoorDestination: function(x, y) {
            return this.doors[this.GridPositionToTileIndex(x, y)];
        },

        _getCheckpoints: function(map) {
            var checkpoints = [];
            _.each(map.checkpoints, function(cp) {
                var area = new Area(cp.x, cp.y, cp.w, cp.h);
                area.id = cp.id;
                checkpoints.push(area);
            });
            return checkpoints;
        },
    
        getCurrentCheckpoint: function(entity) {
            return _.detect(this.checkpoints, function(checkpoint) {
                return checkpoint.contains(entity);
            });
        }
    });
    
    return Map;
});
