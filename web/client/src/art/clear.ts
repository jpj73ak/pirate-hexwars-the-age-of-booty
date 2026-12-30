// Drop every procedural sprite cache (called when leaving a match so a long session does not hold old sprites).
import { clearShipCache, clearShipIconCache } from './ship';
import { clearTownCache } from './town';
import { clearStructCache } from './structs';
import { clearPortraitCache } from './portrait';
import { clearSoftCache } from './helpers';

export function clearAllArtCaches(): void {
  clearShipCache(); clearShipIconCache(); clearTownCache(); clearStructCache(); clearPortraitCache(); clearSoftCache();
}
