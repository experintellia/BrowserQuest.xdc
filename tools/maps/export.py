#!/usr/bin/env python3
import os
import subprocess
import sys

SRC_FILE = 'tmx/map.tmx'

TEMP_FILE = SRC_FILE+'.json'

mode = sys.argv[1] if len(sys.argv) > 1 else 'client'
if mode == 'client':
    DEST_FILE = '../../client/maps/world_client.json'
else:
    DEST_FILE = '../../server/maps/world_server.json'

# Convert the Tiled TMX file to a temporary JSON file
subprocess.run([sys.executable, 'tmx2json.py', SRC_FILE, TEMP_FILE], check=True)

# Map exporting
subprocess.run(['node', 'exportmap.js', TEMP_FILE, DEST_FILE, mode], check=True)

# Remove temporary JSON file
os.remove(TEMP_FILE)
