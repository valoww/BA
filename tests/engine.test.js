const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAP,
  MAP_WIDTH,
  castRay,
  collides,
  hasLineOfSight,
  moveWithCollision,
  rayCircleIntersection,
} = require('../engine.js');

test('la carte est rectangulaire et fermée', () => {
  assert.ok(MAP.every((row) => row.length === MAP_WIDTH));
  assert.ok(MAP.every((row) => row.startsWith('#') && row.endsWith('#')));
  assert.ok(MAP[0].split('').every((tile) => tile === '#'));
  assert.ok(MAP.at(-1).split('').every((tile) => tile === '#'));
});

test('un rayon vers l’est touche la frontière à 13,5 unités', () => {
  const hit = castRay(MAP, 1.5, 1.5, 1, 0);
  assert.equal(hit.side, 0);
  assert.equal(hit.tile, '#');
  assert.ok(Math.abs(hit.distance - 13.5) < 1e-6);
});

test('un rayon vers le nord touche la frontière à 0,5 unité', () => {
  const hit = castRay(MAP, 1.5, 1.5, 0, -1);
  assert.equal(hit.side, 1);
  assert.ok(Math.abs(hit.distance - 0.5) < 1e-6);
});

test('la collision bloque les murs et permet le glissement', () => {
  assert.equal(collides(MAP, 0.5, 1.5, 0.2), true);
  assert.equal(collides(MAP, 1.5, 1.5, 0.2), false);

  const entity = { x: 1.5, y: 1.5 };
  moveWithCollision(MAP, entity, -1, 0.5, 0.2);
  assert.equal(entity.x, 1.5);
  assert.equal(entity.y, 2);

  const blocked = { x: 3.5, y: 1.5 };
  moveWithCollision(MAP, blocked, 0, 1, 0.2);
  assert.equal(blocked.y, 1.5);
});

test('la ligne de vue est bloquée par un mur', () => {
  assert.equal(hasLineOfSight(MAP, 1.5, 1.5, 14.5, 1.5), true);
  assert.equal(hasLineOfSight(MAP, 3.5, 1.5, 3.5, 2.5), false);
});

test('l’intersection rayon-cercle retourne la distance du tir', () => {
  const distance = rayCircleIntersection(0, 0, 1, 0, 5, 0.5, 1);
  assert.ok(Math.abs(distance - (5 - Math.sqrt(0.75))) < 1e-6);
  assert.equal(rayCircleIntersection(0, 0, 1, 0, -5, 0, 1), null);
  assert.equal(rayCircleIntersection(0, 0, 1, 0, 5, 0, 1, 4), null);
});
