"""Pure game data: ship names, captains and their speech lines. No pygame."""
from .core import *

SHIP_NAMES = {PLAYER: ["Salty Mary", "Sea Wolf", "Blue Barnacle", "Wavebreaker", "Lady Fortune", "Driftwood Jack"],
              ENEMY: ["Crimson Tide", "Red Corsair", "Dread Gull", "Scarlet Fang", "Bloody Anchor", "Iron Maiden"]}
SHIP_NAMES[2] = ["Emerald Gale", "Jade Serpent", "Verdant Wake", "Moss Runner", "Green Ghost", "Clover's Curse"]
SHIP_NAMES[3] = ["Violet Dusk", "Amethyst Raven", "Night Orchid", "Twilight Queen", "Plum Phantom", "Lilac Doom"]
SHIP_NAMES[4] = ["Golden Hind", "Amber Wraith", "Sunspar", "Gilded Gull", "Brass Tempest", "Midas Wake"]
SHIP_NAMES[5] = ["Tide Serpent", "Turquoise Dawn", "Coral Dagger", "Sea Jade", "Lagoon Specter", "Tidal Whisper"]
SHIP_NAMES[6] = ["Ember Star", "Copper Blaze", "Sunset Raider", "Cinder Fox", "Flame Gull", "Rusty Cutlass"]
SHIP_NAMES[7] = ["Rose Tattoo", "Pink Pearl", "Blush Corsair", "Thorn Maiden", "Blossom Revenge", "Sugar Fury"]
def class_name(t):
    tot = sum(t)
    return ["Sloop", "Brigantine", "Brigantine", "Frigate", "Frigate", "Galleon", "Galleon", "Man-o'-War", "Man-o'-War", "Dreadnought"][min(tot, 9)]


# ------------------------------------------------------------------ captains
ARCH = {'bold': ("Swashbuckler", "+10% cannon damage"), 'salt': ("Old Salt", "-12% damage taken"), 'scholar': ("Navigator", "+1 sight range"),
        'merchant': ("Quartermaster", "loot+, cheaper upgrades"), 'charmer': ("Rogue", "+12% speed"), 'stoic': ("Gunner", "faster reload")}
class Captain:
    def __init__(self, name, arch, voice, **look): self.name, self.arch, self.voice, self.look = name, arch, voice, look
CAPTAINS = {
    PLAYER: [Captain("Mabel Quill", 'scholar', 7, skin=(236, 190, 150), hair=(228, 228, 234), hairstyle='bun', hat='cap', hatc=(60, 92, 176), coat=(52, 86, 170), specs=True, smile=True),
             Captain("Jack Holt", 'bold', 2, skin=(198, 142, 100), hair=(60, 36, 24), beard='goatee', hat='tricorn', hatc=(28, 44, 104), ear=True, scar=True, smile=True),
             Captain("Barnaby Crook", 'salt', 0, skin=(220, 170, 130), hair=(200, 200, 204), beard='full', beardc=(206, 206, 210), hat='cap', hatc=(70, 76, 100), coat=(64, 88, 140)),
             Captain("Rosalind Reyes", 'charmer', 9, skin=(150, 100, 68), hair=(30, 20, 22), hairstyle='long', hat='bandana', hatc=(224, 70, 80), ear=True, smile=True),
             Captain("Tobias Stone", 'stoic', 1, skin=(112, 76, 52), hair=None, beard='mustache', beardc=(30, 24, 24), hat='none', patch=True),
             Captain("Penny Doubloon", 'merchant', 10, skin=(244, 208, 176), hair=(204, 112, 44), hairstyle='long', hat='tricorn', hatc=(124, 84, 44), smile=True)],
    ENEMY: [Captain("Blackheart Dredge", 'bold', 3, skin=(170, 120, 84), hair=(22, 18, 18), beard='full', hat='captain', hatc=(30, 20, 24), scar=True, smile=True, coat=(120, 30, 34)),
            Captain("Scarlett Vex", 'charmer', 8, skin=(236, 190, 150), hair=(150, 30, 42), hairstyle='long', hat='tricorn', hatc=(94, 22, 32), ear=True, smile=True, coat=(130, 30, 50)),
            Captain("One-Eye Gruff", 'salt', 1, skin=(198, 142, 100), hair=(120, 80, 50), beard='stubble', hat='bandana', hatc=(56, 56, 62), patch=True, coat=(110, 40, 40)),
            Captain("Professor Skarn", 'scholar', 6, skin=(222, 202, 182), hair=None, beard='goatee', beardc=(150, 150, 156), hat='none', specs=True, coat=(100, 36, 70)),
            Captain("Grim Morrow", 'stoic', 0, skin=(112, 76, 52), hair=(20, 20, 20), beard='mustache', beardc=(20, 20, 20), hat='cap', hatc=(44, 44, 54), coat=(100, 30, 30)),
            Captain("Sly Nico Fang", 'merchant', 11, skin=(198, 142, 100), hair=(30, 30, 30), beard='goatee', beardc=(30, 30, 30), hat='bandana', hatc=(232, 190, 60), ear=True, smile=True, coat=(140, 50, 30))]}
LINES = {
 'bold': {'move': ["Wind's up, lads! Let's ride!", "Full sail, straight at trouble!", "Try and keep up, ye barnacles!"],
          'attack': ["Guns out! Let 'em taste iron!", "Ha! A proper scrap at last!", "Broadside 'em, boys!"],
          'hold': ["I'll hold it. Come and try me.", "Nobody touches her on my watch!"],
          'hit': ["Ha! Tickled me!", "That all ye got?", "Ye'll pay for that scratch!"],
          'low': ["She's takin' water! Still fightin'!", "Bleedin' planks, but we're not done!"],
          'upgrade': ["Now THAT'S a proper ship!", "Bigger, bolder, better!"], 'loot': ["Shiny! Mine now!", "Finders keepers, always!"],
          'discover': ["New waters! New trouble!", "Ha! What's over there?"], 'sink': ["Tell 'em I went out LOUD!", "Not like this... glug!"],
          'kill': ["Down she goes! Hahaha!", "Another one for the deep!"], 'idle': ["Itchin' for a fight, cap'n.", "Anyone fancy a brawl?"],
          'capture': ["Plant the colors! She's ours!", "Another port for the crew!"]},
 'salt': {'move': ["Aye. Heading out.", "Tides'll take us where they will.", "Bah, more sailing..."],
          'attack': ["Steady... fire.", "Seen better targets. Fire anyway."], 'hold': ["I've guarded worse places.", "Anchor's down. Nobody passes."],
          'hit': ["Ow! Me old bones!", "Bah! Ye dented the paint!"], 'low': ["She's creakin' like me knees!", "One more hit and it's the drink for us."],
          'upgrade': ["Hmph. Finally, decent timber.", "Good oak. Better than last time."], 'loot': ["Bit o' salvage, eh? Lovely.", "Pockets'll jingle tonight."],
          'discover': ["I know this coast. Mostly.", "Never trust an unmapped rock."], 'sink': ["Forty years at sea... for this?", "Tell me wife I never liked fish."],
          'kill': ["Stay down, scallywag.", "Sea's got ye now."], 'idle': ["Back in my day, ships were wood.", "Smell that salt? Lovely."],
          'capture': ["Hmph. Flag's up. Happy?", "Another port to worry about."]},
 'scholar': {'move': ["Plotting an optimal heading.", "Consulting the charts... off we go!", "Fascinating currents ahead."],
          'attack': ["Calculating trajectory... fire!", "Physics is on our side!"], 'hold': ["A strategic position. Excellent.", "I shall observe and defend."],
          'hit': ["Most impolite!", "Ballistics noted. Ouch."], 'low': ["Structural integrity... concerning!", "My calculations suggest retreat!"],
          'upgrade': ["A marvelous refinement!", "Engineering triumphs again!"], 'loot': ["Salvage! For science. And gold.", "Fascinating cargo."],
          'discover': ["Uncharted! I must sketch this!", "A new entry for my atlas!"], 'sink': ["Hypothesis... disproved...", "Save my notes... blub."],
          'kill': ["Q.E.D.", "As predicted."], 'idle': ["Did you know gulls navigate by stars?", "Hm, the tide is 4% higher."],
          'capture': ["Flag raised. Logged for posterity.", "Conquest, meticulously executed."]},
 'merchant': {'move': ["Time is gold. Sailing!", "Off to drum up business.", "Coin won't earn itself."],
          'attack': ["Bad for business, but fire!", "Consider it a hostile audit!"], 'hold': ["Protecting the investment.", "This harbor's MY asset."],
          'hit': ["That'll cost ye double!", "Damages! I'm billing ye!"], 'low': ["Too expensive to lose! Retreat!", "Hull's bleeding coin!"],
          'upgrade': ["A sound investment!", "Returns guaranteed, I'm sure."], 'loot': ["Profit! Beautiful profit!", "Every coin counts, friend."],
          'discover': ["New market! Lovely.", "Untapped trade routes!"], 'sink': ["Me ledger... me poor ledger...", "Refund! I want a refund!"],
          'kill': ["Liquidated!", "Another debt collected."], 'idle': ["Sure could use more gold.", "Counting coins. Again."],
          'capture': ["Acquisition complete!", "Deed's ours. Pleasure doing business."]},
 'charmer': {'move': ["Wind in my hair, let's go!", "Adventure calls, darling.", "Catch me if ye can."],
          'attack': ["Sorry, sweetheart, nothing personal!", "Fire, and smile while ye do!"], 'hold': ["I'll keep her safe. Promise.", "Lovely spot. I'll stay a while."],
          'hit': ["Rude! Not the hair!", "Ooh, feisty!"], 'low': ["Dear me, I'm coming apart!", "Not my best look, this sinking."],
          'upgrade': ["Darling, it suits us!", "New look, same charm."], 'loot': ["Ooh, a little gift for me!", "How thoughtful of the sea."],
          'discover': ["Ooh, somewhere new to charm!", "Gorgeous view over there."], 'sink': ["Tell them I was fabulous...", "Such a waste of a coat."],
          'kill': ["Ta-ta, sweetheart!", "Oh dear. Terribly sorry."], 'idle': ["Anyone seen a decent tavern?", "Smile, lads, we're heroes."],
          'capture': ["Flag's up! Clap, everyone!", "Another heart won, another port."]},
 'stoic': {'move': ["Moving.", "Course set.", "Understood."], 'attack': ["Target acquired.", "Firing.", "Guns ready. Fire."],
          'hold': ["Holding position.", "No one passes."], 'hit': ["Noted.", "Damage taken."], 'low': ["Hull critical.", "Survival unlikely. Suggest retreat."],
          'upgrade': ["Upgrade complete.", "Acceptable."], 'loot': ["Salvage secured.", "Cargo aboard."], 'discover': ["New territory.", "Contact: land."],
          'sink': ["...", "Mission failed."], 'kill': ["Target down.", "Threat neutralized."], 'idle': ["Awaiting orders.", "Quiet. Too quiet."],
          'capture': ["Town secured.", "Flag raised."]}}

def _derive(names, f, rot):
    base = CAPTAINS[ENEMY][rot:] + CAPTAINS[ENEMY][:rot]; out = []
    for nm, c in zip(names, base):
        look = dict(c.look)
        for k in ('coat', 'hatc'):
            if k in look: look[k] = mix(look[k], FCOL[f], .65)
        out.append(Captain(nm, c.arch, c.voice, **look))
    return out
CAPTAINS[2] = _derive(["Fern Halloran", "Captain Moss", "Juniper Vane", "Basil Crake", "Olive Redfern", "Sage Thorn"], 2, 2)
CAPTAINS[3] = _derive(["Lady Amethyst", "Orion Drake", "Violet Nightingale", "Silas Dusk", "Plum Harrow", "Mauve McGee"], 3, 4)
CAPTAINS[4] = _derive(["Aurelia Vance", "Captain Saffron", "Golden Jack", "Marigold Pike", "Ambrose Cole", "Honey West"], 4, 1)
CAPTAINS[5] = _derive(["Marina Cove", "Cyan Sparrow", "Jade Holloway", "Captain Reef", "Aqua Sinclair", "Stormy Pearl"], 5, 3)
CAPTAINS[6] = _derive(["Emberly Hart", "Rusty Flint", "Sunny Delgado", "Copper Reyes", "Tangerine Jack", "Blaze Turner"], 6, 5)
CAPTAINS[7] = _derive(["Rosalind Bloom", "Pinkerton", "Lily Rosewood", "Briar Rose", "Captain Blush", "Poppy Rourke"], 7, 2)
RESCUED = [
    Captain("Finn Tidewell", 'charmer', 4, skin=(236, 190, 150), hair=(214, 150, 70), hairstyle='long', hat='bandana', hatc=(60, 170, 150), smile=True, ear=True),
    Captain("Old Maggie Flint", 'salt', 5, skin=(222, 182, 150), hair=(210, 210, 216), hairstyle='bun', hat='none', smile=True, specs=True),
    Captain("Zeke Marlowe", 'bold', 6, skin=(150, 100, 68), hair=(24, 20, 22), beard='goatee', hat='tricorn', hatc=(92, 60, 30), scar=True, smile=True),
    Captain("Dr. Ines Vale", 'scholar', 10, skin=(198, 142, 100), hair=(40, 30, 40), hairstyle='long', hat='cap', hatc=(40, 110, 110), specs=True),
    Captain("Cutter Bramwell", 'stoic', 2, skin=(222, 182, 150), hair=None, beard='full', beardc=(120, 80, 50), hat='none', patch=True),
    Captain("Lucky Pim", 'merchant', 11, skin=(236, 190, 150), hair=(120, 80, 50), beard='mustache', beardc=(120, 80, 50), hat='captain', hatc=(120, 30, 30), smile=True)]
RESCUED_SHIPS = ["Wandering Star", "Lost Fortune", "Pearl of the Deep", "Drifter's Luck", "Stormchaser", "Forgotten Promise"]
HOLIDAY = [
    Captain("Father Time", 'salt', 8, special='fathertime', skin=(240, 214, 186), hair=(245, 246, 250), beard='full', beardc=(244, 245, 250), hat='none', coat=(72, 64, 128)),
    Captain("Baby New Year", 'charmer', 11, special='babynewyear', skin=(250, 216, 188), hair=(232, 196, 120), hairstyle='short', hat='none', coat=(248, 244, 230))]
HOLIDAY_NAMES = {c.name for c in HOLIDAY}
HOLIDAY_SHIPS = {"Father Time": "Father Time's Hourglass", "Baby New Year": "Baby New Year's Firework"}
HOLIDAY_LINES = {
 'Father Time': {'sink': ["Time catches up with us all...", "My last sand grain has fallen..."],
                 'kill': ["Your time is up!", "Midnight strikes for you!"],
                 'capture': ["This harbor's time has come!", "A new year, a new flag!"],
                 'low': ["Even time must bend...", "My sand is running low!"],
                 'hit': ["Oof! Mind the beard!", "That nearly stopped my clock!"],
                 'attack': ["Time for a fresh start!", "Your last second is ticking!"],
                 'move': ["Tick-tock, onward!", "The old year sails on."],
                 'hold': ["I'll keep watch over the new year.", "Nothing slips past Father Time."],
                 'idle': ["Happy New Year, sailors!", "A toast to the year ahead!"]},
 'Baby New Year': {'sink': ["Waah! I need a nap...", "Back to the nursery..."],
                   'kill': ["New year, new victory!", "Out with the old!"],
                   'capture': ["This port is my birthday present!", "A new year and a new harbor!"],
                   'low': ["I'm too young to sink!", "Somebody fetch my bottle!"],
                   'hit': ["Ouch! Not the party hat!", "Hey, watch the rattle!"],
                   'attack': ["Party poppers away!", "Let's start the year with a bang!"],
                   'move': ["Off to a fresh start!", "Full speed into the new year!"],
                   'hold': ["I'll guard it till midnight!", "Nothing gets past the New Year!"],
                   'idle': ["Happy New Year, everyone!", "This year is going to be grand!"]}}
_EXTRA = {
 'bold': {'map': ["A map! Treasure, here I come!", "X marks my next fortune!"], 'treasure': ["HA! Gold by the chestful!", "Bigger than I dreamed!"],
          'rescue': ["Welcome aboard, ye lucky souls!", "Saved! Now ye fight for me!"]},
 'salt': {'map': ["Hmph. A map. Could be real.", "Old paper, old secrets."], 'treasure': ["Well I'll be. Real gold.", "Forty years and finally!"], 'rescue': ["Climb aboard, don't drip.", "Thought the sea'd keep ye."]},
 'scholar': {'map': ["Cartographically exquisite!", "A chart! Delightful!"], 'treasure': ["Hypothesis confirmed: gold!", "Excavation successful!"], 'rescue': ["Fascinating survivors!", "Rescue logged. Welcome!"]},
 'merchant': {'map': ["A map means profit!", "Buried assets, at last!"], 'treasure': ["Jackpot! Write it down!", "Return on investment: huge!"], 'rescue': ["More crew, more profit!", "Free labor! I mean, hello!"]},
 'charmer': {'map': ["Ooh, a treasure map!", "Mysterious and gorgeous."], 'treasure': ["Darling, we're rich!", "Shiny! All mine. Ours."], 'rescue': ["Hop aboard, handsome!", "Rescued! You're welcome."]},
 'stoic': {'map': ["Map acquired.", "Coordinates noted."], 'treasure': ["Treasure secured.", "Dig complete."], 'rescue': ["Crew recovered.", "Castaways aboard."]}}
for _k, _v in _EXTRA.items(): LINES[_k].update(_v)

