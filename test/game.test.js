'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const game = require('../game.js');

test('multiplier rises every 5 streak and caps at x5', () => {
  assert.equal(game.multiplierForStreak(0), 1);
  assert.equal(game.multiplierForStreak(4), 1);
  assert.equal(game.multiplierForStreak(5), 2);
  assert.equal(game.multiplierForStreak(19), 4);
  assert.equal(game.multiplierForStreak(20), 5);
  assert.equal(game.multiplierForStreak(99), 5);
});

test('points apply multiplier to good targets, decoys stay flat', () => {
  assert.equal(game.pointsForHit('orb', 0), 100);
  assert.equal(game.pointsForHit('orb', 5), 200);
  assert.equal(game.pointsForHit('gold', 20), 1500);
  assert.equal(game.pointsForHit('decoy', 20), -150);
  assert.equal(game.pointsForHit('nope', 0), 0);
});

test('difficulty ramps across the 60 second run', () => {
  assert.equal(game.spawnIntervalMs(0), 720);
  assert.equal(game.spawnIntervalMs(60), 360);
  assert.ok(game.spawnIntervalMs(30) < game.spawnIntervalMs(0));
  assert.equal(game.lifeScale(0), 1);
  assert.ok(Math.abs(game.lifeScale(60) - 0.68) < 1e-9);
  assert.equal(game.spawnIntervalMs(999), 360);
});

test('rank tiers cover the score range', () => {
  assert.match(game.rankForScore(0).title, /Rookie/);
  assert.match(game.rankForScore(3500).title, /Warming/);
  assert.match(game.rankForScore(6500).title, /Sharpshooter/);
  assert.match(game.rankForScore(10000).title, /Reflex Pro/);
  assert.match(game.rankForScore(14000).title, /Sky Legend/);
});

test('weighted target picker respects weights at extremes', () => {
  assert.equal(game.pickTargetType(() => 0), 'orb');
  assert.equal(game.pickTargetType(() => 0.999), 'decoy');
  const counts = {};
  let seed = 42;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 4000; i++) {
    const t = game.pickTargetType(rng);
    counts[t] = (counts[t] || 0) + 1;
  }
  assert.ok(counts.orb > counts.swift);
  assert.ok(counts.swift > counts.gold);
  assert.ok(counts.decoy > 0);
});

test('accuracy and leaderboard helpers', () => {
  assert.equal(game.accuracyPercent(0, 0), null);
  assert.equal(game.accuracyPercent(3, 4), 75);
  const board = game.addScore(
    [{ name: 'A', score: 500, date: 2 }, { name: 'B', score: 900, date: 3 }],
    { name: 'C', score: 900, date: 1 },
    2
  );
  assert.deepEqual(board.map((e) => e.name), ['C', 'B']);
});
