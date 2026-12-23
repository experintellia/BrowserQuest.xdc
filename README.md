BrowserQuest
============

BrowserQuest is a HTML5/JavaScript multiplayer game experiment.

This is a port to [webxdc](https://webxdc.org): the game is a single `.xdc` file that runs inside a chat, without any server.
Everyone in the chat who has it open plays in the same world.


Building
--------

    python3 build.py

creates `browserquest.xdc`. Python 3 is all it needs. Attach the file to a chat in Delta Chat or another messenger that supports webxdc.

`npm test` builds the app and checks the multiplayer part (needs nodejs, but no packages).
To try it with several players in a browser: `npx @webxdc/webxdc-dev run dist`.


Documentation
-------------

See [client/README.md](client/README.md), [server/README.md](server/README.md) and [tools/maps/README.md](tools/maps/README.md).


License
-------

Code is licensed under MPL 2.0. Content is licensed under CC-BY-SA 3.0.
See the LICENSE file for details.


Credits
-------
Created by [Little Workshop](http://www.littleworkshop.fr):

* Franck Lecollinet - [@whatthefranck](http://twitter.com/whatthefranck)
* Guillaume Lecollinet - [@glecollinet](http://twitter.com/glecollinet)