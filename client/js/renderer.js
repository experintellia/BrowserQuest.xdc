
define(['camera', 'item', 'character', 'player'], 
function(Camera, Item, Character, Player) {

    var EMPTY = '#25221b'; // like the tiles around caves and houses

    var Renderer = Class.extend({
        init: function(game, canvas, background, foreground) {
            this.game = game;
            this.context = (canvas && canvas.getContext) ? canvas.getContext("2d") : null;
            this.background = (background && background.getContext) ? background.getContext("2d") : null;
            this.foreground = (foreground && foreground.getContext) ? foreground.getContext("2d") : null;
        
            this.canvas = canvas;
            this.forecanvas = foreground;

            this.initFPS();
            this.tilesize = 16;
        
            this.touch = window.matchMedia("(hover: none)").matches; // whether the last input came from a finger, which needs no cursor
        
            this.rescale();
        
            this.lastTime = new Date();
            this.frameCount = 0;
            this.maxFPS = this.FPS;
            this.realFPS = 0;
            this.isDebugInfoVisible = false;
        
            this.animatedTileCount = 0;
            this.highTileCount = 0;
        },
    
        setTileset: function(tileset) {
            this.tileset = tileset;
        },
    
        /**
         * Chooses the size of the game area. The media queries are the same as in the stylesheets.
         *
         * @returns {Boolean} Whether anything has changed.
         */
        rescale: function() {
            var before = [this.scale, this.mobile, this.portrait, this.rows].join(),
                width = window.innerWidth,
                height = this.getViewport().height,
                self = this;
            
            this.mobile = window.matchMedia("(max-width: 800px), (max-height: 500px)").matches;
            // The second condition keeps this layout while a phone's keyboard is open
            this.portrait = this.mobile && window.matchMedia("(max-aspect-ratio: 1/1), (max-width: 500px)").matches;
            this.barHeight = this.portrait ? 90 : 34; // see #container in main.css
            // The number of rows that fills the screen best. The view moves by two rows less than that,
            // and with these numbers it never touches more than two of the server's zones, which are
            // 12 rows high. The server only tells about the player's zone and the ones next to it, so
            // monsters may be missing in the outermost row at the top and bottom.
            this.rows = !this.mobile ? 14 : _.max([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 26], function(rows) {
                var h = rows * 32 + self.barHeight;
                
                return Math.pow(Math.min(width / 480, height / h), 2) * h;
            });
            this.scale = window.matchMedia("(min-width: 1501px) and (min-height: 871px)").matches ? 3 : 2;
            
            if([this.scale, this.mobile, this.portrait, this.rows].join() === before) {
                return false;
            }
            this.createCamera();
            this.initFont();
            return true;
        },

        /**
         * The visible part of the page: on some phones the keyboard covers the page instead of shrinking it.
         */
        getViewport: function() {
            return window.visualViewport || { height: window.innerHeight, offsetTop: 0 };
        },

        createCamera: function() {
            var self = this;
            
            this.camera = new Camera(this);
        
            _.each([this.context, this.background, this.foreground], function(ctx) {
                ctx.canvas.width = self.camera.gridW * self.tilesize * self.scale;
                ctx.canvas.height = self.camera.gridH * self.tilesize * self.scale;
                ctx.imageSmoothingEnabled = false; // is reset by resizing the canvas
            });
        },
    
        initFPS: function() {
            this.FPS = 50;
        },
    
        initFont: function() {
            var fontsize;
        
            switch(this.scale) {
                case 2:
                    fontsize = this.portrait ? 16 : 13; break;
                case 3:
                    fontsize = 20;
            }
            this.setFontSize(fontsize);
        },
    
        setFontSize: function(size) {
            var font = size+"px GraphicPixel";
        
            this.context.font = font;
            this.background.font = font;
        },

        drawText: function(text, x, y, centered, color, strokeColor) {
            var ctx = this.context;
            
            var strokeSize;
        
            switch(this.scale) {
                case 2:
                    strokeSize = 3; break;
                case 3:
                    strokeSize = 5;
            }
            
            if(text && x && y) {
                ctx.save();
                if(centered) {
                    ctx.textAlign = "center";
                }
                ctx.strokeStyle = strokeColor || "#373737";
                ctx.lineWidth = strokeSize;
                ctx.strokeText(text, x, y);
                ctx.fillStyle = color || "white";
                ctx.fillText(text, x, y);
                ctx.restore();
            }
        },
    
        drawCellRect: function(x, y, color) {
            this.context.save();
            this.context.lineWidth = 2*this.scale;
            this.context.strokeStyle = color;
            this.context.translate(x+2, y+2);
            this.context.strokeRect(0, 0, (this.tilesize * this.scale) - 4, (this.tilesize * this.scale) - 4);
            this.context.restore();
        },

        drawCellHighlight: function(x, y, color) {
            var s = this.scale,
                ts = this.tilesize,
                tx = x * ts * s,
                ty = y * ts * s;
        
            this.drawCellRect(tx, ty, color);
        },
    
        drawTargetCell: function() {
            var mouse = this.game.getMouseGridPosition();
        
            if(this.game.targetCellVisible && !(mouse.x === this.game.selectedX && mouse.y === this.game.selectedY)) {
                this.drawCellHighlight(mouse.x, mouse.y, this.game.targetColor);
            }
        },
    
        drawAttackTargetCell: function() {
            var mouse = this.game.getMouseGridPosition(),
                entity = this.game.getEntityAt(mouse.x, mouse.y),
                s = this.scale;
        
            if(entity) {
                this.drawCellRect(entity.x * s, entity.y * s, "rgba(255, 0, 0, 0.5)");
            }
        },
    
        drawOccupiedCells: function() {
            var positions = this.game.entityGrid;
        
            if(positions) {
                for(var i=0; i < positions.length; i += 1) {
                    for(var j=0; j < positions[i].length; j += 1) {
                        if(!_.isNull(positions[i][j])) {
                            this.drawCellHighlight(i, j, "rgba(50, 50, 255, 0.5)");
                        }
                    }
                }
            }
        },
    
        drawPathingCells: function() {
            var grid = this.game.pathingGrid;
        
            if(grid && this.game.debugPathing) {
                for(var y=0; y < grid.length; y += 1) {
                    for(var x=0; x < grid[y].length; x += 1) {
                        if(grid[y][x] === 1 && this.game.camera.isVisiblePosition(x, y)) {
                            this.drawCellHighlight(x, y, "rgba(50, 50, 255, 0.5)");
                        }
                    }
                }
            }
        },

        drawSelectedCell: function() {
            var sprite = this.game.cursors["target"],
                anim = this.game.targetAnimation;
        
            if(this.game.selectedCellVisible && sprite && anim) {
                var frame = anim.currentFrame,
                    s = this.scale,
                    w = sprite.width,
                    h = sprite.height,
                    ts = 16;

                this.context.drawImage(sprite.image, frame.x, frame.y, w, h,
                                       this.game.selectedX * ts * s,
                                       this.game.selectedY * ts * s,
                                       w * s, h * s);
            }
        },
    
        clearScaledRect: function(ctx, x, y, w, h) {
            var s = this.scale;
        
            ctx.clearRect(x * s, y * s, w * s, h * s);
        },

        drawCursor: function() {
            var mx = this.game.mouse.x,
                my = this.game.mouse.y,
                s = this.scale;
        
            this.context.save();
            if(this.game.currentCursor && this.game.currentCursor.isLoaded) {
                this.context.drawImage(this.game.currentCursor.image, 0, 0, 14, 14, mx, my, 14*s, 14*s);
            }
            this.context.restore();
        },

        drawScaledImage: function(ctx, image, x, y, w, h, dx, dy) {
            _.each(arguments, function(arg) {
                if(_.isUndefined(arg) || _.isNaN(arg) || _.isNull(arg) || arg < 0) {
                    log.error("x:"+x+" y:"+y+" w:"+w+" h:"+h+" dx:"+dx+" dy:"+dy, true);
                    throw Error("A problem occured when trying to draw on the canvas");
                }
            });
        
            ctx.drawImage(image,
                          x,
                          y,
                          w,
                          h,
                          dx * this.scale,
                          dy * this.scale,
                          w * this.scale,
                          h * this.scale);
        },

        drawTile: function(ctx, tileid, tileset, setW, gridW, cellid) {
            if(tileid !== -1) { // -1 when tile is empty in Tiled. Don't attempt to draw it.
                this.drawScaledImage(ctx,
                                     tileset,
                                     getX(tileid + 1, setW) * this.tilesize,
                                     Math.floor(tileid / setW) * this.tilesize,
                                     this.tilesize,
                                     this.tilesize,
                                     getX(cellid + 1, gridW) * this.tilesize,
                                     Math.floor(cellid / gridW) * this.tilesize);
            }
        },
    
        clearTile: function(ctx, gridW, cellid) {
            var s = this.scale,
                ts = this.tilesize,
                x = getX(cellid + 1, gridW) * ts * s,
                y = Math.floor(cellid / gridW) * ts * s,
                w = ts * s,
                h = w;
        
            ctx.clearRect(x, y, h, w);
        },

        drawEntity: function(entity) {
            var sprite = entity.sprite,
                shadow = this.game.shadows["small"],
                anim = entity.currentAnimation;
        
            if(anim && sprite) {
                var	frame = anim.currentFrame,
                    s = this.scale,
                    x = frame.x,
                    y = frame.y,
                    w = sprite.width,
                    h = sprite.height,
                    ox = sprite.offsetX * s,
                    oy = sprite.offsetY * s,
                    dx = entity.x * s,
                    dy = entity.y * s,
                    dw = w * s,
                    dh = h * s;
            
                if(entity.isFading) {
                    this.context.save();
                    this.context.globalAlpha = entity.fadingAlpha;
                }
            
                this.drawEntityName(entity);
            
                this.context.save();
                if(entity.flipSpriteX) {
                    this.context.translate(dx + this.tilesize*s, dy);
                    this.context.scale(-1, 1);
                }
                else if(entity.flipSpriteY) {
                    this.context.translate(dx, dy + dh);
                    this.context.scale(1, -1);
                }
                else {
                    this.context.translate(dx, dy);
                }
            
                if(entity.isVisible()) {
                    if(entity.hasShadow()) {
                        this.context.drawImage(shadow.image, 0, 0, shadow.width, shadow.height,
                                               0,
                                               entity.shadowOffsetY * s,
                                               shadow.width * s, shadow.height * s);
                    }
                
                    this.context.drawImage(sprite.image, x, y, w, h, ox, oy, dw, dh);

                    if(entity instanceof Item && entity.kind !== Types.Entities.CAKE) {
                        var sparks = this.game.sprites["sparks"],
                            anim = this.game.sparksAnimation,
                            frame = anim.currentFrame,
                            sx = sparks.width * frame.index,
                            sy = sparks.height * anim.row,
                            sw = sparks.width,
                            sh = sparks.width;

                        this.context.drawImage(sparks.image, sx, sy, sw, sh,
                                               sparks.offsetX * s,
                                               sparks.offsetY * s,
                                               sw * s, sh * s);
                    }
                }
            
                if(entity instanceof Character && !entity.isDead && entity.hasWeapon()) {
                    var weapon = this.game.sprites[entity.getWeaponName()];
        
                    if(weapon) {
                        var weaponAnimData = weapon.animationData[anim.name],
                            index = frame.index < weaponAnimData.length ? frame.index : frame.index % weaponAnimData.length,
                            wx = weapon.width * index,
                            wy = weapon.height * anim.row,
                            ww = weapon.width,
                            wh = weapon.height;

                        this.context.drawImage(weapon.image, wx, wy, ww, wh,
                                               weapon.offsetX * s,
                                               weapon.offsetY * s,
                                               ww * s, wh * s);
                    }
                }
            
                this.context.restore();
            
                if(entity.isFading) {
                    this.context.restore();
                }
            }
        },

        drawEntities: function() {
            var self = this;
        
            this.game.forEachVisibleEntityByDepth(function(entity) {
                if(entity.isLoaded) {
                    self.drawEntity(entity);
                }
            });
        },
        
        drawEntityName: function(entity) {
            this.context.save();
            if(entity.name && entity instanceof Player) {
                var color = (entity.id === this.game.playerId) ? "#fcda5c" : "white";
                this.drawText(entity.name,
                              (entity.x + 8) * this.scale,
                              (entity.y + entity.nameOffsetY) * this.scale,
                              true,
                              color);
            }
            this.context.restore();
        },

        drawTerrain: function() {
            var self = this,
                m = this.game.map,
                tilesetwidth = this.tileset.width / m.tilesize;
        
            this.game.forEachVisibleTile(function (id, index) {
                if(!m.isHighTile(id) && !m.isAnimatedTile(id)) { // Don't draw unnecessary tiles
                    self.drawTile(self.background, id, self.tileset, tilesetwidth, m.width, index);
                }
            }, 1);
        },
    
        drawAnimatedTiles: function() {
            var self = this,
                m = this.game.map,
                tilesetwidth = this.tileset.width / m.tilesize;
        
            this.animatedTileCount = 0;
            this.game.forEachAnimatedTile(function (tile) {
                self.drawTile(self.context, tile.id, self.tileset, tilesetwidth, m.width, tile.index);
                self.animatedTileCount += 1;
            });
        },
    
        drawHighTiles: function(ctx) {
            var self = this,
                m = this.game.map,
                tilesetwidth = this.tileset.width / m.tilesize;
        
            this.highTileCount = 0;
            this.game.forEachVisibleTile(function (id, index) {
                if(m.isHighTile(id)) {
                    self.drawTile(ctx, id, self.tileset, tilesetwidth, m.width, index);
                    self.highTileCount += 1;
                }
            }, 1);
        },

        drawBackground: function(ctx, color) {
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        },

        drawFPS: function() {
            var nowTime = new Date(),
                diffTime = nowTime.getTime() - this.lastTime.getTime();

            if (diffTime >= 1000) {
                this.realFPS = this.frameCount;
                this.frameCount = 0;
                this.lastTime = nowTime;
            }
            this.frameCount++;
        
            //this.drawText("FPS: " + this.realFPS + " / " + this.maxFPS, 30, 30, false);
            this.drawText("FPS: " + this.realFPS, 30, 30, false);
        },
    
        drawDebugInfo: function() {
            if(this.isDebugInfoVisible) {
                this.drawFPS();
                this.drawText("A: " + this.animatedTileCount, 100, 30, false);
                this.drawText("H: " + this.highTileCount, 140, 30, false);
            }
        },
    
        drawCombatInfo: function() {
            var self = this;
        
            switch(this.scale) {
                case 2: this.setFontSize(20); break;
                case 3: this.setFontSize(30); break;
            }
            this.game.infoManager.forEachInfo(function(info) {
                self.context.save();
                self.context.globalAlpha = info.opacity;
                self.drawText(info.value, (info.x + 8) * self.scale, Math.floor(info.y * self.scale), true, info.fillColor, info.strokeColor);
                self.context.restore();
            });
            this.initFont();
        },
    
        setCameraView: function(ctx) {
            ctx.translate(-this.camera.x * this.scale, -this.camera.y * this.scale);
        },
    
        clearScreen: function(ctx) {
            ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        },
    
        getPlayerImage: function() {
            var canvas = document.createElement('canvas'),
    	        ctx = canvas.getContext('2d'),
    	        player = this.game.player,
    	        sprite = player.getArmorSprite(),
    	        spriteAnim = sprite.animationData["idle_down"],
    	        // character
    	        row = spriteAnim.row,
                w = sprite.width,
                h = sprite.height,
    	        y = row * h,
    	        // weapon
    	        weapon = this.game.sprites[this.game.player.getWeaponName()],
    	        ww = weapon.width,
    	        wh = weapon.height,
    	        wy = wh * row,
    	        offsetX = (weapon.offsetX - sprite.offsetX),
    	        offsetY = (weapon.offsetY - sprite.offsetY),
    	        // shadow
    	        shadow = this.game.shadows["small"],
    	        sw = shadow.width,
    	        sh = shadow.height,
    	        ox = -sprite.offsetX,
    	        oy = -sprite.offsetY;
	    
    	    canvas.width = w;
    	    canvas.height = h;
	    
    	    ctx.clearRect(0, 0, w, h);
    	    ctx.drawImage(shadow.image, 0, 0, sw, sh, ox, oy, sw, sh);
    	    ctx.drawImage(sprite.image, 0, y, w, h, 0, 0, w, h);
            ctx.drawImage(weapon.image, 0, wy, ww, wh, offsetX, offsetY, ww, wh);
        
            return canvas.toDataURL("image/png");
        },
    
        /**
         * Covers the parts of other caves and houses that would fit on the screen.
         */
        drawOtherRooms: function(ctx) {
            var map = this.game.map,
                player = this.game.player,
                room = player ? map.getRoom(player.gridX, player.gridY) : map.room, // no player: they are dead
                size = this.tilesize * this.scale;
            
            if(room) {
                ctx.fillStyle = EMPTY;
                this.camera.forEachVisiblePosition(function(x, y) {
                    var isInRoom = _.any([[-1, -1], [1, -1], [-1, 1], [1, 1]], function(d) { // the walls exceed it by one tile
                        return map.getScreen(x + d[0], y + d[1]) in room;
                    });
                    
                    if(!isInRoom) {
                        ctx.fillRect(x * size, y * size, size, size);
                    }
                }, 1);
            }
        },

        renderStaticCanvases: function() {
            this.clearScreen(this.foreground);
            this.foreground.save();
                this.setCameraView(this.foreground);
                this.drawOtherRooms(this.foreground);
            this.foreground.restore();
        
            this.background.fillStyle = EMPTY; // not everything has a tile
            this.background.fillRect(0, 0, this.canvas.width, this.canvas.height);
            this.background.save();
                this.setCameraView(this.background);
                this.drawTerrain();
            this.background.restore();
        },

        renderFrame: function() {
            this.clearScreen(this.context);
        
            this.context.save();
                this.setCameraView(this.context);
                this.drawAnimatedTiles();
            
                if(this.game.started) {
                    this.drawSelectedCell();
                    if(!this.touch) {
                        this.drawTargetCell();
                    }
                }

                //this.drawOccupiedCells();
                this.drawPathingCells();
                this.drawEntities();
                this.drawCombatInfo();
                this.drawHighTiles(this.context);
            this.context.restore();
        
            // Overlay UI elements
            if(!this.touch) {
                this.drawCursor();
            }
            this.drawDebugInfo();
        }
    });

    var getX = function(id, w) {
        if(id == 0) {
            return 0;
        }
        return (id % w == 0) ? w - 1 : (id % w) - 1;
    };
    
    return Renderer;
});
