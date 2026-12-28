import { describe, it, expect } from 'vitest';
import {
  EMMANUEL_BEATS, EMMANUEL_DURATION, EMMANUEL_SPEAKERS, EmmanuelCutscene,
} from '../src/cutsceneEmmanuel';
import { CW, CH } from '../src/cutscene';

const KEY_LINE = 'Look at me, lads. A thief, a murderer, and a proud old fool. Tonight, I don’t need you to fear me. Tonight, we celebrate a King who left a throne higher than any ship’s mast to come down into the mud for wretches like us.';

describe('Emmanuel: The Captain Steps Down — storyboard data', () => {
  it('has the five ordered beats with typed metadata', () => {
    expect(EMMANUEL_BEATS.map(b => b.id)).toEqual(['pride', 'song', 'step-down', 'kneel', 'true-king']);
    expect(EMMANUEL_BEATS.map(b => b.title)).toEqual([
      'I. The Throne of Pride', 'II. The Convicting Song', 'III. Stepping Down', 'IV. Kneeling in the Dirt', 'V. Pointing to the True King',
    ]);
    for (const b of EMMANUEL_BEATS) {
      expect(b.duration).toBeGreaterThan(10);
      expect(b.lines.length).toBeGreaterThan(2);
      expect(b.camera.focus.length).toBeGreaterThan(0);
      expect(b.layers.length).toBeGreaterThan(3);
      expect(b.lighting.warmLantern).toBeGreaterThanOrEqual(0);
      expect(b.lighting.starLight).toBeGreaterThanOrEqual(0);
      for (const ln of b.lines) expect(EMMANUEL_SPEAKERS[ln.speaker]).toBeTruthy();
    }
    expect(EMMANUEL_DURATION).toBeCloseTo(EMMANUEL_BEATS.reduce((a, b) => a + b.duration, 0), 6);
  });

  it('keeps the interactive Beat III prompt and the key Beat V line', () => {
    const step = EMMANUEL_BEATS[2]!;
    expect(step.prompt?.label).toBe('[ Step Down from the Quarterdeck ]');
    expect(step.prompt?.required).toBe(true);
    expect(step.promptAt).toBeGreaterThan(0);
    const king = EMMANUEL_BEATS[4]!;
    const captainLine = king.lines.find(ln => ln.speaker === 'captain')!;
    expect(captainLine.text).toBe(KEY_LINE);
    expect(captainLine.text).toContain('wretches like us');
    const scripture = EMMANUEL_BEATS.flatMap(b => b.lines).filter(ln => ln.speaker === 'scripture').map(ln => ln.text).join(' ');
    expect(scripture).toContain('Philippians 2:6');
    expect(scripture).toContain('God with us');
  });

  it('the narrative makes the captain a fellow sinner, not a savior', () => {
    const all = EMMANUEL_BEATS.flatMap(b => b.lines.map(l => l.text)).join(' ');
    expect(all).toContain('I am not your savior');
    expect(all).toContain('A thief, a murderer, and a proud old fool');
    expect(all).toContain('O come, O come, Emmanuel');
    expect(all).toContain('a beggar who found bread');
  });
});

describe('EmmanuelCutscene controller', () => {
  it('plays typewriter lines, pauses for the Beat III prompt, then advances and finishes', () => {
    const c = new EmmanuelCutscene('standalone');
    expect(c.currentBeatId).toBe('pride');
    c.update(.05);
    c.advance();                                    // first click jumps to the first line's start
    expect(c.beatTime).toBeGreaterThan(0);
    const beforeTyped = c.typedChars;
    c.update(.4);
    expect(c.typedChars).toBeGreaterThan(beforeTyped);   // typewriter reveals more characters
    c.advance();                                    // completes the line
    expect(c.typedChars).toBe(c.currentLine!.text.length);
    // skip through to Beat III and let the prompt become active
    for (let i = 0; i < 4 && c.beatIndex < 2; i++) c.skipBeat();
    expect(c.currentBeatId).toBe('step-down');
    c.beatTime = c.beat.promptAt!;
    c.update(.02);
    expect(c.awaitingPrompt).toBe(true);
    const frozen = c.beatTime;
    c.update(2);
    expect(c.beatTime).toBe(frozen);                // the story waits for the player's act
    expect(c.hit(CW / 2, 455, CW, CH, true)).toBe('prompt');
    expect(c.activatePrompt()).toBe(true);
    expect(c.promptTriggered).toBe(true);
    expect(c.awaitingPrompt).toBe(false);
    c.update(1.0);
    expect(c.promptElapsed).toBeCloseTo(1.0, 5);    // the kenosis animation advances after the prompt
    // walk the rest of the beats with the skip button and finish cleanly
    let guard = 0;
    while (!c.done && guard++ < 20) c.skipBeat();
    expect(c.done).toBe(true);
  });

  it('top-right Continue skips chapters, and Menu/Esc works only on the standalone stage', () => {
    const c = new EmmanuelCutscene('standalone');
    const contX = CW - 246 + 112, contY = 40;
    expect(c.hit(contX, contY, CW, CH, true)).toBe('continue');
    expect(c.hit(60, 40, CW, CH, true)).toBe('menu');
    expect(c.hit(60, 40, CW, CH, false)).not.toBe('menu');
    c.skipBeat();
    expect(c.beatIndex).toBe(1);
    // on-demand prompt: the Step Down button pauses at the prompt rather than skipping it
    c.skipBeat();
    expect(c.currentBeatId).toBe('step-down');
    c.skipBeat();
    expect(c.awaitingPrompt).toBe(true);
    expect(c.currentBeatId).toBe('step-down');
    c.activatePrompt();
    c.update(.1);
    c.skipBeat();
    expect(c.currentBeatId).toBe('kneel');
  });

  it('clean teardown runs the finish hook once', () => {
    const c = new EmmanuelCutscene('match');
    let n = 0; c.onFinish = () => { n++; };
    c.finish(); c.complete();
    expect(c.done).toBe(true);
    expect(n).toBe(1);
  });
});
