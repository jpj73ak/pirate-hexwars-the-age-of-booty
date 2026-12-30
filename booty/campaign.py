"""Pirate Hexwars: The Age of Booty - story campaign data (0.15 "Forts & Stories").

Each chapter is a plain dict consumed by World(cfg, scenario=CHAPTER) in booty/sim.py and shown to the client through
welcome.chap / GET /campaign. Pure data: no imports beyond booty.core.

Schema of a chapter dict:
    key       unique short id (also the value of cfg['chapter'])
    title     chapter title            sub    one-line subtitle
    blurb     1-2 sentence pitch shown on the chapter card
    brief     the briefing card text shown when the match starts
    seed      int, fixed map seed (same map for everyone, every time)
    ai        number of computer fleets (1..2); humans from the lobby fill the remaining seats (co-op up to 6)
    diff      0 Easy / 1 Normal / 2 Hard
    weather   0/1 drifting storm cells        wind  0/1 turning trade wind
    shipcls   0/1 classes on/off              ammo  0/1 all ammo types on/off
    gold, wood        starting resources for the human team
    ships     list of ship class kinds every human captain starts with (e.g. ['brig', 'brig', 'sloop'])
    objectives  list of dicts: {'id', 'type', 'need', 'text', 'optional': 0/1}
                types: capture (towns captured), hold (towns held at once), dig (treasure hoards dug),
                       rescue (castaways rescued), sink (enemy ships sunk), discover (towns discovered),
                       defend (keep every home port for 'need' seconds)
    lose      'no_towns' (default: lose when the human team holds no town) or 'never'
    lines     list of dialogue lines, each one of:
                {'at': seconds, 'who': speaker, 'text': ...}
                {'on': 'start', 'who': ..., 'text': ...}
                {'on': 'capture'|'dig'|'rescue'|'sink', 'n': count, 'who': ..., 'text': ...}
                {'on': 'obj', 'id': objective id, 'who': ..., 'text': ...}
              'who' should be a captain name from booty/data.py (CAPTAINS / RESCUED / HOLIDAY) so the client can draw a portrait.
    unlocks   short text shown on the chapter-complete card ("Unlocks: ...") - purely informational.

CHAPTERS is filled in below; CHAPTER_ORDER fixes the play order.
"""
from .core import MAX_PLAYERS

CHAPTERS = {
    'ch1': {
        'key': 'ch1', 'title': 'The First Watch', 'sub': 'Learn the helm with Old Maggie Flint',
        'blurb': 'A calm dawn, a wise old mentor, and two harbors waiting for a steady hand. Every voyage of faith begins with a faithful first watch.',
        'brief': "Welcome aboard, captain! Old Maggie Flint has sailed these waters for forty years, and today she is teaching you the ropes. "
                 "Sail your three brigs out and capture two towns for the fleet: fire on a port until she strikes her colors, then move in close to raise your flag. "
                 "Stay near your ships, keep a weather eye on the horizon, and remember that a good watch is a gift to the whole crew. "
                 "'Unless the Lord watches over the city, the watchmen stand guard in vain.' (Psalm 127:1)",
        'seed': 1501, 'ai': 1, 'diff': 0, 'weather': 0, 'wind': 0, 'shipcls': 0, 'ammo': 0, 'gold': 120, 'wood': 80, 'ships': ['brig', 'brig', 'brig'],
        'objectives': [{'id': 'watch', 'type': 'capture', 'need': 2, 'text': 'Capture 2 towns', 'optional': 0}],
        'epilogue': 'The lanterns of two harbors burn steady tonight, and Old Maggie says the watch was kept well. Rest, captain - the sea will still be there at dawn.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.5, 'who': 'Old Maggie Flint', 'text': "Easy now, captain. Calm sea and a kind dawn. Let's keep a good watch together."},
            {'at': 1.6, 'who': 'Old Maggie Flint', 'text': 'Sail your ships close to a port and fire till she strikes her colors, then move in to raise your flag.'},
            {'at': 2.8, 'who': 'Blackheart Dredge', 'text': "Blue sails on my horizon? Come and take a harbor if ye've the nerve, young captain!"},
            {'on': 'capture', 'n': 1, 'who': 'Old Maggie Flint', 'text': 'Ha! One harbor flies your colors. A steady hand on the wheel already.'},
            {'on': 'capture', 'n': 2, 'who': 'Old Maggie Flint', 'text': 'Two ports! Well kept, captain. A faithful watch blesses every ship in the fleet.'},
            {'on': 'obj', 'id': 'watch', 'who': 'Old Maggie Flint', 'text': "That's the watch kept. Rest easy tonight - tomorrow we sail into rougher weather."},
        ],
        'unlocks': "Unlocks: Chapter 2 - Bearing One Another's Burdens",
    },
    'ch2': {
        'key': 'ch2', 'title': "Bearing One Another's Burdens", 'sub': 'Hold the home harbor through the storm',
        'blurb': 'A squall has swept in over the bay, and a raider fleet means to starve the home harbor out. Stand fast together until the weather breaks.',
        'brief': 'Storm clouds are rolling across the bay and the enemy means to cut us off. '
                 'Keep every home port in friendly hands for a full 75 seconds, and take one town for the fleet while you are at it. '
                 'Inside a storm your ships slow down and their guns reload more slowly, so give the black clouds a wide berth when you can. '
                 "No sailor stands this watch alone: bear one another's burdens, and so fulfill the law of Christ. (Galatians 6:2)",
        'seed': 1502, 'ai': 1, 'diff': 1, 'weather': 1, 'wind': 0, 'shipcls': 1, 'ammo': 1, 'gold': 110, 'wood': 80, 'ships': ['brig', 'brig', 'sloop'],
        'objectives': [{'id': 'stand', 'type': 'defend', 'need': 75, 'text': 'Keep every home port for 75 seconds', 'optional': 0},
                       {'id': 'relief', 'type': 'capture', 'need': 1, 'text': 'Capture 1 town', 'optional': 0}],
        'epilogue': 'The squall passed and not a plank was lost; the fleet stood by one another until the weather broke. Fair winds always come again to those who keep watch together.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Old Maggie Flint', 'text': "Storm's coming fast, captain! Keep the home harbor ours and stand by one another."},
            {'at': 1.8, 'who': 'Old Maggie Flint', 'text': 'Dark clouds slow a ship and foul her reload. Slip around the squall if ye can, and mind your shot!'},
            {'at': 2.9, 'who': 'Blackheart Dredge', 'text': 'Hide behind the weather all ye like. Red sails will be at yer door by supper!'},
            {'on': 'capture', 'n': 1, 'who': 'Old Maggie Flint', 'text': "A new port for the fleet! That'll teach 'em to plague honest sailors."},
            {'on': 'obj', 'id': 'stand', 'who': 'Old Maggie Flint', 'text': 'The home harbor held! Seventy-five seconds and not a plank lost.'},
            {'on': 'obj', 'id': 'relief', 'who': 'Old Maggie Flint', 'text': "Relief has come, and it came on our sails. Bear one another's burdens - that's the whole of it."},
        ],
        'unlocks': 'Unlocks: Chapter 3 - Where Your Treasure Is',
    },
    'ch3': {
        'key': 'ch3', 'title': 'Where Your Treasure Is', 'sub': 'Race for buried treasure on the turning wind',
        'blurb': "Rumors of buried chests are flying across the bay, and every fleet wants the lion's share. Follow the maps, dig two hoards, and take a town while you are at it.",
        'brief': 'Buried chests are turning up on these islands, and every fleet wants the lion\'s share. '
                 'Follow the treasure map markers to dig up two hoards, and capture one town for the fleet on your way. '
                 'The trade wind turns slowly across the bay - run before it and your ships fly, fight against it and they crawl. '
                 'So mind where your heart is set: where your treasure is, there your heart will be also. (Matthew 6:21)',
        'seed': 1503, 'ai': 1, 'diff': 1, 'weather': 0, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'gold': 100, 'wood': 70, 'ships': ['brig', 'brig', 'sloop'],
        'objectives': [{'id': 'hoards', 'type': 'dig', 'need': 2, 'text': 'Dig up 2 treasure hoards', 'optional': 0},
                       {'id': 'port', 'type': 'capture', 'need': 1, 'text': 'Capture 1 town', 'optional': 0}],
        'epilogue': 'Two chests sit safe in your hold, but it is the crew that shares the sailing that keeps its worth. Gold glitters; a thankful heart glows.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Lucky Pim', 'text': "Ha! Treasure, captain! Old maps never lie... well, hardly ever. Let's dig two hoards before the others wake up."},
            {'at': 1.9, 'who': 'Lucky Pim', 'text': 'Feel that wind? Run with it and yer sails sing. Fight it and ye may as well row.'},
            {'at': 3.0, 'who': 'One-Eye Gruff', 'text': "Gold's a cruel master, friends. Best leave the digging to them as can fight for it!"},
            {'on': 'dig', 'n': 1, 'who': 'Lucky Pim', 'text': "A chest! Shiny and honest. One more, captain!"},
            {'on': 'dig', 'n': 2, 'who': 'Lucky Pim', 'text': "Two hoards! Now that's a fair wage for a day's sail."},
            {'on': 'capture', 'n': 1, 'who': 'Old Maggie Flint', 'text': 'A town for the fleet too! Wealth is a fine servant and a poor master, captain.'},
            {'on': 'obj', 'id': 'hoards', 'who': 'Lucky Pim', 'text': 'The hoards are ours! Still, the best treasure is the crew that shares the sailing.'},
            {'on': 'obj', 'id': 'port', 'who': 'Old Maggie Flint', 'text': 'Town and treasure both. Keep your heart set on what lasts, captain.'},
        ],
        'unlocks': 'Unlocks: Chapter 4 - The Least of These',
    },
    'ch4': {
        'key': 'ch4', 'title': 'The Least of These', 'sub': 'Rescue storm castaways and shelter them well',
        'blurb': 'A storm has scattered three friendly crews onto the rocks. Pull them from the water, bring them home, and hold two towns together.',
        'brief': 'A squall has wrecked three friendly ships along the coast, and their crews are clinging to the rocks. '
                 'Sail close to a castaway to pull them aboard - every rescued captain joins your fleet with a ship of their own. '
                 'Rescue three castaways, and hold two towns at once so there is a safe harbor to bring them home to. '
                 'The storm still slows ships and reloads alike, and the wind is turning, so choose your course with care. '
                 'Whatever you did for one of the least of these, you did for me. (Matthew 25:40)',
        'seed': 1504, 'ai': 1, 'diff': 1, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'gold': 110, 'wood': 80, 'ships': ['brig', 'brig', 'sloop'],
        'objectives': [{'id': 'castaways', 'type': 'rescue', 'need': 3, 'text': 'Rescue 3 castaways', 'optional': 0},
                       {'id': 'shelter', 'type': 'hold', 'need': 2, 'text': 'Hold 2 towns at once', 'optional': 0}],
        'epilogue': 'Three crews sleep warm and dry tonight because you turned back for them. Every hand pulled from the sea is a flag planted in a kinder world.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Dr. Ines Vale', 'text': "Captain! Wreckage in the swells and crews on the rocks. Sail close and we'll haul them aboard!"},
            {'at': 1.8, 'who': 'Dr. Ines Vale', 'text': 'Every soul ye pull from the sea joins yer fleet with a ship of her own. Three, if the storm allows.'},
            {'at': 3.0, 'who': 'Scarlett Vex', 'text': "Castaways? Let the sea keep what it's taken, sweetheart. There's towns to win!"},
            {'on': 'rescue', 'n': 1, 'who': 'Dr. Ines Vale', 'text': 'There - warm blankets and dry powder. One soul safe. Two more, captain!'},
            {'on': 'rescue', 'n': 3, 'who': 'Dr. Ines Vale', 'text': "Three crews saved! They'll speak your name kindly in every port on this coast."},
            {'on': 'obj', 'id': 'shelter', 'who': 'Old Maggie Flint', 'text': 'Two towns in friendly hands. Now every rescued sailor has a roof and a fire.'},
            {'on': 'obj', 'id': 'castaways', 'who': 'Dr. Ines Vale', 'text': 'All three safe. Whatever ye do for the least of these, captain, ye do for the One who made the sea.'},
        ],
        'unlocks': 'Unlocks: Chapter 5 - A Strong Tower',
    },
    'ch5': {
        'key': 'ch5', 'title': 'A Strong Tower', 'sub': 'Raise a fort beside the home island',
        'blurb': 'Raiders are prowling the coast of the home island. Raise an island fort or watchtower of your own, take two towns, and send two enemy ships to the bottom.',
        'brief': 'Word has come that the raiders are coming for our islands, so it is time to raise some stone. '
                 'On your home island, build an island fort (120 gold, 80 wood) to keep the raiders off your harbor, '
                 'or a watchtower (60 gold, 40 wood) to spot them early and a harbour (90 gold, 70 wood) to patch your ships. '
                 'Capture two towns and sink two enemy ships to break the raid. '
                 'The name of the Lord is a strong tower; the righteous run to it and are safe. (Proverbs 18:10)',
        'seed': 1505, 'ai': 1, 'diff': 1, 'weather': 0, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'gold': 160, 'wood': 120, 'ships': ['brig', 'galleon', 'sloop'],
        'objectives': [{'id': 'ports', 'type': 'capture', 'need': 2, 'text': 'Capture 2 towns', 'optional': 0},
                       {'id': 'raiders', 'type': 'sink', 'need': 2, 'text': 'Sink 2 enemy ships', 'optional': 0}],
        'epilogue': 'Your fort stands over the harbor and the raiders have slipped away into the fog. A tower keeps a harbor safe; a faithful friend keeps the heart safe.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Barnaby Crook', 'text': "Raiders comin', captain. Time we put some stone between them and our harbor."},
            {'at': 1.8, 'who': 'Cutter Bramwell', 'text': 'Build on the home island: a fort to fight, a watchtower to watch, a harbour to mend. Costs coin, saves hulls.'},
            {'at': 3.0, 'who': 'Blackheart Dredge', 'text': "Hide behind yer walls if it comforts ye! We'll see how they hold in a gale of iron!"},
            {'on': 'capture', 'n': 1, 'who': 'Barnaby Crook', 'text': 'One port down. Good timber, good stone, and nobody got hurt that needn\'t.'},
            {'on': 'sink', 'n': 1, 'who': 'Cutter Bramwell', 'text': "Struck her colors and sent her down. That's one raider fewer."},
            {'on': 'sink', 'n': 2, 'who': 'Barnaby Crook', 'text': 'Two sunk! The raiders are pulling back. A strong tower holds when the storm is loudest.'},
            {'on': 'obj', 'id': 'ports', 'who': 'Old Maggie Flint', 'text': 'Two towns flying our flag, and now a stout wall beside the home harbor. Run to the Lord, captain, and ye shall be safe.'},
            {'on': 'obj', 'id': 'raiders', 'who': 'Barnaby Crook', 'text': 'The raid is broken! Proverbs was right - a strong tower is a mighty good neighbor.'},
        ],
        'unlocks': 'Unlocks: Chapter 6 - Blessed Are the Peacemakers',
    },
    'ch6': {
        'key': 'ch6', 'title': 'Blessed Are the Peacemakers', 'sub': 'Make peace between two quarrelling fleets',
        'blurb': 'Red and violet fleets are fighting over the same bay, and both are spoiling for a fight. Hold three towns at once, capture three, and prove there is a better way.',
        'brief': 'Two rival fleets are quarrelling over these waters, and both are spoiling for a fight. '
                 'Hold three towns at once and capture three in all to steady the bay and bring the quarrel to an end. '
                 'If friends sail with you, send them a hail and make peace with the Right of Parley - one team of friends is stronger than two lonely crews. '
                 'Storms are drifting through as well, so keep clear of the clouds when you can. '
                 'Blessed are the peacemakers, for they will be called children of God. (Matthew 5:9)',
        'seed': 1506, 'ai': 2, 'diff': 1, 'weather': 1, 'wind': 0, 'shipcls': 1, 'ammo': 1, 'gold': 120, 'wood': 90, 'ships': ['brig', 'brig', 'sloop'],
        'objectives': [{'id': 'anchorage', 'type': 'hold', 'need': 3, 'text': 'Hold 3 towns at once', 'optional': 0},
                       {'id': 'treaty', 'type': 'capture', 'need': 3, 'text': 'Capture 3 towns', 'optional': 0}],
        'epilogue': 'The quarrelling colors fly side by side over three quiet towns. You brought two stubborn fleets to the same table - and the bay is the better for it.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Old Maggie Flint', 'text': "Look at 'em squabble - Red and Violet at each other's throats over a few harbors."},
            {'at': 1.5, 'who': 'Blackheart Dredge', 'text': 'Those violet dogs think these waters are theirs! Stand aside, Blue, and watch us settle it!'},
            {'at': 2.3, 'who': 'Lady Amethyst', 'text': 'Settle it? You can barely steer, Dredge. The bay belongs to whoever holds three towns!'},
            {'at': 3.0, 'who': 'Old Maggie Flint', 'text': 'Hold three towns at once and capture three, captain. And if friends sail with ye, hail them and make peace - a team of friends beats two lonely crews.'},
            {'on': 'capture', 'n': 3, 'who': 'Old Maggie Flint', 'text': 'Three towns taken, and the quarrelling crews are running low on powder and words.'},
            {'on': 'obj', 'id': 'anchorage', 'who': 'Lady Amethyst', 'text': "Three harbors held at once, and Blue still sails straight. Perhaps there's a better way to settle a bay."},
            {'on': 'obj', 'id': 'treaty', 'who': 'Blackheart Dredge', 'text': 'Peace, then, Lady Amethyst - and peace with you, Blue. Blessed are the peacemakers, for they shall be called children of God.'},
        ],
        'unlocks': 'Unlocks: Chapter 7 - The Old Has Gone',
    },
    'ch7': {
        'key': 'ch7', 'title': 'The Old Has Gone', 'sub': 'Outlast Father Time and Baby New Year in the winter storm',
        'blurb': "New Year's Eve, and Father Time and Baby New Year have each raised a fleet to race you across the winter bay. Keep the home harbor, take two towns, and outlast the old year.",
        'brief': "It is New Year's Eve on the bay, and Father Time and Baby New Year are each leading a fleet against you. "
                 'Keep every home port in friendly hands for 60 seconds, capture two towns, and sink three enemy ships to see the new year in. '
                 'Winter storms drift across the water and the wind is turning, so mind the clouds and run before the tempest. '
                 'If anyone is in Christ, the new creation has come: the old has gone, the new is here! (2 Corinthians 5:17)',
        'seed': 1507, 'ai': 2, 'diff': 1, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'gold': 130, 'wood': 100, 'ships': ['brig', 'brig', 'galleon'],
        'objectives': [{'id': 'home', 'type': 'defend', 'need': 60, 'text': 'Keep every home port for 60 seconds', 'optional': 0},
                       {'id': 'towns', 'type': 'capture', 'need': 2, 'text': 'Capture 2 towns', 'optional': 0},
                       {'id': 'sunk', 'type': 'sink', 'need': 3, 'text': 'Sink 3 enemy ships', 'optional': 0}],
        'epilogue': "The old year slips beneath the waves with Father Time's last salute, and the bells of the new year ring out across the winter bay. What is past is past; a new morning is already on the horizon.",
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Old Maggie Flint', 'text': "New Year's Eve, captain! Father Time and the baby year have each raised a fleet to race us across the bay."},
            {'at': 1.6, 'who': 'Father Time', 'text': "Tick-tock, captain! Keep your harbor sixty seconds and prove the old year can't rush you."},
            {'at': 2.4, 'who': 'Baby New Year', 'text': 'And sink three ships! Out with the old, out with the old!'},
            {'at': 3.0, 'who': 'Old Maggie Flint', 'text': 'Mind the winter squall and the turning wind. Let the old year go, captain - the new one is already coming.'},
            {'on': 'capture', 'n': 2, 'who': 'Old Maggie Flint', 'text': "Two towns! The new year's looking brighter all the time."},
            {'on': 'sink', 'n': 3, 'who': 'Father Time', 'text': 'Three of mine down... aye, my hour is nearly spent. Well sailed, captain!'},
            {'on': 'obj', 'id': 'home', 'who': 'Baby New Year', 'text': "Sixty seconds safe! The new year's off to a good start!"},
            {'on': 'obj', 'id': 'sunk', 'who': 'Old Maggie Flint', 'text': 'The old has gone and the new has come! Happy New Year, captain - sail on in hope.'},
        ],
        'unlocks': 'Unlocks: Chapter 8 - Grace Abounds',
    },
    'ch8': {
        'key': 'ch8', 'title': 'Grace Abounds', 'sub': 'One last free-for-all for the whole bay',
        'blurb': 'Every fleet, every fort, every squall and wind in the bay, all at once for one last race. Hold five towns and keep the home harbor ninety seconds - and hear good news before the bells ring.',
        'brief': 'This is it, captain: every fleet in the bay, every fort and tower, storms and turning winds, all at once for one last free-for-all. '
                 'Hold five towns at once and keep every home port in friendly hands for 90 seconds to win the day. '
                 'Raise forts and watchtowers where they will do the most good, choose your shot from round, chain, grape and mortar, and keep friends close. '
                 'Here is a trustworthy saying, worthy of full acceptance: Christ Jesus came into the world to save sinners - of whom I am the foremost. (1 Timothy 1:15)',
        'seed': 1508, 'kraken': 1, 'ai': 2, 'diff': 2, 'weather': 1, 'wind': 1, 'shipcls': 1, 'ammo': 1, 'gold': 160, 'wood': 120, 'ships': ['galleon', 'brig', 'brig'],
        'objectives': [{'id': 'crown', 'type': 'hold', 'need': 5, 'text': 'Hold 5 towns at once', 'optional': 0},
                       {'id': 'keep', 'type': 'defend', 'need': 90, 'text': 'Keep every home port for 90 seconds', 'optional': 0}],
        'epilogue': 'Five flags, one harbor, and every ship in the bay singing the same song. You sailed through storms and wars '
                    'to a table set with grace - and there is room for one more seat. The Age of Booty has begun.',
        'lose': 'no_towns',
        'lines': [
            {'at': 0.6, 'who': 'Old Maggie Flint', 'text': 'Here it is, captain - one last free-for-all for the whole bay. Every sail, every fort, every squall.'},
            {'at': 1.6, 'who': 'Blackheart Dredge', 'text': "I've chased ye across half the sea, Blue... and ye never once answered hate with hate."},
            {'at': 2.4, 'who': 'Lucky Pim', 'text': "Hold five towns and keep the home harbor ninety seconds! And raise a fort or two while ye're at it - they're worth their weight in gold."},
            {'at': 3.0, 'who': 'Father Time', 'text': "Time for one more round before the bells! Give it everything ye've got, sailors!"},
            {'on': 'capture', 'n': 3, 'who': 'Old Maggie Flint', 'text': 'Three towns! Keep sailing steady, captain - grace carries a fleet further than fury.'},
            {'on': 'obj', 'id': 'keep', 'who': 'Old Maggie Flint', 'text': 'The home harbor stands! Ninety seconds of storms and still our flag flies.'},
            {'on': 'obj', 'id': 'crown', 'who': 'Blackheart Dredge', 'text': "Five towns... I've done dark deeds in these waters, captain, and ye answered with kindness. Forgive me, and I'll sail a better course."},
            {'on': 'obj', 'id': 'crown', 'who': 'Old Maggie Flint', 'text': 'Neither do I condemn ye, old friend - go, and sail a new one. Grace abounds! Thank ye for playing The Age of Booty!'},
        ],
        'unlocks': 'Unlocks: The Age of Booty - thank you for playing!',
    },
}
CHAPTER_ORDER = ['ch1', 'ch2', 'ch3', 'ch4', 'ch5', 'ch6', 'ch7', 'ch8']


def chapter_meta(key):
    """The public description of a chapter (safe to send to clients; no story lines, no seed)."""
    c = CHAPTERS.get(key)
    if not c: return None
    return {'key': c['key'], 'title': c.get('title', ''), 'sub': c.get('sub', ''), 'blurb': c.get('blurb', ''), 'brief': c.get('brief', ''),
            'objectives': [[o['id'], o.get('text', o['id']), 1 if o.get('optional') else 0] for o in c.get('objectives', [])],
            'epilogue': c.get('epilogue', ''),
            'unlocks': c.get('unlocks', ''), 'ai': c.get('ai', 1), 'humans_max': max(1, min(6, MAX_PLAYERS - c.get('ai', 1)))}


def catalog():
    """Every chapter in play order, for GET /campaign and the story screen."""
    return [dict(chapter_meta(k), order=i + 1) for i, k in enumerate(CHAPTER_ORDER) if k in CHAPTERS]
