#!/usr/bin/env node

var fs = require("fs"),
    processMap = require('./processmap'),
    log = console;
    
var source = process.argv[2],
    destination = process.argv[3],
    mode = process.argv[4];

if(!source || !destination) {
    console.log("Usage : ./exportmap.js map_file json_file [mode]");
    console.log("Optional parameter : mode. Values: \"server\" (default) or \"client\".");
    process.exit(0);
}

function main() {
    getTiledJSONmap(source, function(json) {
        var options = { mode: mode || "server" },
            map = processMap(json, options);
        
        var jsonMap = JSON.stringify(map); // Save the processed map object as JSON data
        
        fs.writeFile(destination, jsonMap, function(err, file) {
            log.info("Finished processing map file: "+ destination + " was saved.");
        });
    });
}

// Loads the temporary JSON Tiled map converted by tmx2json.py
function getTiledJSONmap(filename, callback) {
    var self = this;
    
    fs.exists(filename, function(exists) {
        if(!exists) {  
            log.error(filename + " doesn't exist.")
            return;
        }
    
        fs.readFile(source, function(err, file) {
            callback(JSON.parse(file.toString()));
        });
    });
}

main();