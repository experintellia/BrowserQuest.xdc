
var isInt = function(n) {
    return (n % 1) === 0;
};

var TRANSITIONEND = 'transitionend';

// The game logs every single step, so only errors are passed on.
var log = {
    debug: function() {},
    info: function() {},
    error: function(message) { console.error(message); }
};
