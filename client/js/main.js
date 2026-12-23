
define(['jquery', 'app', 'net', 'server', 'game'], function($, App, Net, startServer, Game) {
    var app, game, net;

    var initApp = function() {
        var data = app.storage.data;
        
        if(data.hasAlreadyPlayed) {
            $('#parchment').removeClass().addClass('loadcharacter');
            $('#playername').text(data.player.name);
            if(data.player.image) {
                $('#playerimage').attr('src', data.player.image);
            }
        }
        $('#nameinput').val((window.webxdc.selfName || '').slice(0, 15).replace(/[\uD800-\uDBFF]$/, '') /* half an emoji */);

        $('.barbutton').click(function() {
            $(this).toggleClass('active');
        });

        $('#chatbutton').click(function() {
            if($('#chatbutton').hasClass('active')) {
                app.showChat();
            } else {
                app.hideChat();
            }
        });

        $('#helpbutton').click(function() {
            app.toggleAbout();
        });

        $('#achievementsbutton').click(function() {
            app.toggleAchievements();
            if(app.blinkInterval) {
                clearInterval(app.blinkInterval);
            }
            $(this).removeClass('blink');
        });

        $('#instructions').click(function() {
            app.hideWindows();
        });

        $('.clickable').click(function(event) {
            event.stopPropagation();
        });

        $('#toggle-credits').click(function() {
            app.toggleCredits();
        });

        $('#create-new span').click(function() {
            app.animateParchment('loadcharacter', 'confirmation');
        });

        $('.delete').click(function() {
            app.storage.clear();
            app.animateParchment('confirmation', 'createcharacter');
        });

        $('#cancel span').click(function() {
            app.animateParchment('confirmation', 'loadcharacter');
        });
        
        $('.ribbon').click(function() {
            app.toggleAbout();
        });

        $('#nameinput').bind("keyup", function() {
            app.toggleButton();
        });

        $('#previous').click(function() {
            var $achievements = $('#achievements');
    
            if(app.currentPage === 1) {
                return false;
            } else {
                app.currentPage -= 1;
                $achievements.removeClass().addClass('active page' + app.currentPage);
            }
        });

        $('#next').click(function() {
            var $achievements = $('#achievements'),
                $lists = $('#lists'),
                nbPages = $lists.children('ul').length;
    
            if(app.currentPage === nbPages) {
                return false;
            } else {
                app.currentPage += 1;
                $achievements.removeClass().addClass('active page' + app.currentPage);
            }
        });

        $('#notifications div').bind(TRANSITIONEND, app.resetMessagesPosition.bind(app));

        $('.close').click(function() {
            app.hideWindows();
        });
    
        $('.play div').click(function() {
            startPlaying();
        });
        
        $('form').submit(function() {
            return false;
        });

        $('#nameinput').keydown(function(event) {
            if(event.which === 13) {
                startPlaying();
                return false;
            }
        });

        $('body').click(function() {
            if($('#parchment').hasClass('credits')) {
                if(game.started) {
                    app.closeInGameCredits();
                } else {
                    app.toggleCredits();
                }
            }
            
            if($('#parchment').hasClass('about')) {
                if(game.started) {
                    app.closeInGameAbout();
                } else {
                    app.toggleAbout();
                }
            }
        });
    };
    
    var startPlaying = function() {
        var name = app.storage.hasAlreadyPlayed() ? app.storage.data.player.name : $.trim($('#nameinput').val());
        
        app.tryStartingGame(name, function() {
            $('#nameinput').blur(); // exit keyboard on mobile
        });
    };
    
    var initGame = function() {
        var canvas = document.getElementById("entities"),
            background = document.getElementById("background"),
            foreground = document.getElementById("foreground"),
            input = document.getElementById("chatinput");

        game = new Game(app);
        game.setup('#bubbles', canvas, background, foreground, input);
        game.setStorage(app.storage);
        game.setNet(net);
        app.setGame(game);
        game.loadMap();
        
        app.fit();
        $(window).resize(app.resizeUi.bind(app));
        if(window.visualViewport) { // the keyboard of iPhones
            $(window.visualViewport).bind('resize scroll', app.resizeUi.bind(app));
        }

        game.onGameStart(function() {
            app.initEquipmentIcons();
            app.initHealthBar();
            game.updateBars();
            if(!net.channel && game.hasNeverStarted) {
                setTimeout(function() {
                    game.showNotification("No realtime support: playing alone");
                }, 6000); // after the welcome message
            }
        });

        game.onPlayerDeath(function() {
            app.hideWindows();
            $('body').addClass('death');
        });

        game.onPlayerEquipmentChange(function() {
            app.initEquipmentIcons();
        });

        game.onPlayerInvincible(function() {
            $('#hitpoints').toggleClass('invincible');
        });

        game.onNbPlayersChange(function(nbPlayers) {
            $("#playercount span.count").text(nbPlayers);
            $("#playercount span:nth-child(2)").text(nbPlayers === 1 ? "player" : "players");
        });

        game.onAchievementUnlock(function(id, name, description) {
            app.unlockAchievement(id, name);
        });

        game.onNotification(function(message) {
            app.showMessage(message);
        });

        // These also cover touch screens. The game reacts to a press, not to its release.
        $('#foreground').bind('pointerdown', function(event) {
            if(event.originalEvent.button) {
                return; // not the left one
            }
            game.renderer.touch = event.originalEvent.pointerType !== 'mouse';
            app.setMouseCoordinates(event.originalEvent);
            if(game.started) {
                game.movecursor();
                game.click();
            }
            app.hideWindows();
        });

        $(document).bind('pointermove', function(event) {
            game.renderer.touch = event.originalEvent.pointerType !== 'mouse';
            if(!game.renderer.touch) {
                app.setMouseCoordinates(event.originalEvent);
                if(game.started) {
                    game.movecursor();
                }
            }
        });
        
        $('#respawn').click(function() {
            game.audioManager.playSound("revive");
            game.restart();
            $('body').removeClass('death');
        });

        $(document).keydown(function(e) {
            if(e.which === 13) { // Enter
                app.showChat();
            } else if(e.which === 27) { // ESC
                app.hideWindows();
            }
        });
        
        $('#chatinput').keydown(function(e) {
            var $chat = $('#chatinput');

            if(e.which === 13) {
                if($chat.val() !== '' && game.player) {
                    game.say($chat.val());
                }
                $chat.val('');
                app.hideChat();
                return false;
            }
            
            if(e.which === 27) {
                app.hideChat();
                return false;
            }
        });
        
        $('#mutebutton').click(function() {
            game.audioManager.toggle();
        });
    };
    
    $(document).ready(function() {
        app = new App();
        net = new Net(window.webxdc, function(state, elapsed) { return startServer(game.map.serverMap, state, elapsed); }, function() { return document.hidden; });
        
        document.addEventListener('visibilitychange', function() {
            if(document.hidden) {
                app.storage.flush();
            }
            net.tick(); // hands over the world before this page may get suspended
        });
        window.addEventListener('pagehide', function() {
            net.leave();
            app.storage.flush();
        });
        window.addEventListener('pageshow', function(event) {
            if(event.persisted) {
                window.location.reload(); // has left the game before
            }
        });
        
        initGame();
        app.storage.load(function() {
            initApp();
            $('body').addClass('ready');
        });
    });
});
