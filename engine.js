const BAEngine = (() => {
  const MAP = [
    '################',
    '#..............#',
    '#..##======##..#',
    '#..##......##..#',
    '#..............#',
    '#.....####.....#',
    '#.....#..#.....#',
    '#.....#..#.....#',
    '#..............#',
    '#..##......##..#',
    '#..##======##..#',
    '#..............#',
    '#.....####.....#',
    '#..............#',
    '#..............#',
    '################',
  ];

  const MAP_WIDTH = MAP[0].length;
  const MAP_HEIGHT = MAP.length;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function isWall(map, x, y) {
    if (y < 0 || y >= map.length || x < 0 || x >= map[0].length) {
      return true;
    }
    return map[y][x] !== '.';
  }

  function tileAt(map, x, y) {
    if (y < 0 || y >= map.length || x < 0 || x >= map[0].length) {
      return '#';
    }
    return map[y][x];
  }

  function collides(map, x, y, radius = 0.2) {
    const minX = Math.floor(x - radius);
    const maxX = Math.floor(x + radius);
    const minY = Math.floor(y - radius);
    const maxY = Math.floor(y + radius);

    for (let tileY = minY; tileY <= maxY; tileY += 1) {
      for (let tileX = minX; tileX <= maxX; tileX += 1) {
        if (isWall(map, tileX, tileY)) {
          return true;
        }
      }
    }
    return false;
  }

  function moveWithCollision(map, entity, deltaX, deltaY, radius = 0.2) {
    let moved = false;

    if (!collides(map, entity.x + deltaX, entity.y, radius)) {
      entity.x += deltaX;
      moved = moved || deltaX !== 0;
    }
    if (!collides(map, entity.x, entity.y + deltaY, radius)) {
      entity.y += deltaY;
      moved = moved || deltaY !== 0;
    }
    return moved;
  }

  function castRay(map, originX, originY, rayDirX, rayDirY, maxDistance = 40) {
    if (Math.abs(rayDirX) + Math.abs(rayDirY) < 1e-8) {
      return null;
    }

    let mapX = Math.floor(originX);
    let mapY = Math.floor(originY);
    const deltaDistX = Math.abs(rayDirX) < 1e-8 ? Infinity : Math.abs(1 / rayDirX);
    const deltaDistY = Math.abs(rayDirY) < 1e-8 ? Infinity : Math.abs(1 / rayDirY);
    let stepX;
    let stepY;
    let sideDistX;
    let sideDistY;

    if (rayDirX < 0) {
      stepX = -1;
      sideDistX = (originX - mapX) * deltaDistX;
    } else {
      stepX = 1;
      sideDistX = (mapX + 1 - originX) * deltaDistX;
    }
    if (rayDirY < 0) {
      stepY = -1;
      sideDistY = (originY - mapY) * deltaDistY;
    } else {
      stepY = 1;
      sideDistY = (mapY + 1 - originY) * deltaDistY;
    }

    for (let step = 0; step < 128; step += 1) {
      let distance;
      let side;
      if (sideDistX < sideDistY) {
        distance = sideDistX;
        sideDistX += deltaDistX;
        mapX += stepX;
        side = 0;
      } else {
        distance = sideDistY;
        sideDistY += deltaDistY;
        mapY += stepY;
        side = 1;
      }

      if (distance > maxDistance) {
        return null;
      }
      if (isWall(map, mapX, mapY)) {
        const perpendicularDistance = side === 0
          ? (mapX - originX + (1 - stepX) / 2) / rayDirX
          : (mapY - originY + (1 - stepY) / 2) / rayDirY;
        let wallX = side === 0
          ? originY + perpendicularDistance * rayDirY
          : originX + perpendicularDistance * rayDirX;
        wallX -= Math.floor(wallX);
        return {
          distance: Math.max(0.0001, perpendicularDistance),
          side,
          mapX,
          mapY,
          tile: tileAt(map, mapX, mapY),
          wallX,
        };
      }
    }
    return null;
  }

  function hasLineOfSight(map, x0, y0, x1, y1) {
    const deltaX = x1 - x0;
    const deltaY = y1 - y0;
    const distance = Math.hypot(deltaX, deltaY);
    const steps = Math.max(1, Math.ceil(distance / 0.1));

    for (let step = 1; step < steps; step += 1) {
      const t = step / steps;
      const tileX = Math.floor(x0 + deltaX * t);
      const tileY = Math.floor(y0 + deltaY * t);
      if (isWall(map, tileX, tileY)) {
        return false;
      }
    }
    return true;
  }

  function rayCircleIntersection(originX, originY, dirX, dirY, centerX, centerY, radius, maxDistance = Infinity) {
    const toX = centerX - originX;
    const toY = centerY - originY;
    const projection = toX * dirX + toY * dirY;
    if (projection < 0 || projection > maxDistance) {
      return null;
    }

    const perpendicularSquared = toX * toX + toY * toY - projection * projection;
    const radiusSquared = radius * radius;
    if (perpendicularSquared > radiusSquared) {
      return null;
    }

    const offset = Math.sqrt(Math.max(0, radiusSquared - perpendicularSquared));
    const distance = Math.max(0, projection - offset);
    return distance <= maxDistance ? distance : null;
  }

  return {
    MAP,
    MAP_WIDTH,
    MAP_HEIGHT,
    clamp,
    isWall,
    tileAt,
    collides,
    moveWithCollision,
    castRay,
    hasLineOfSight,
    rayCircleIntersection,
  };
})();

globalThis.BAEngine = BAEngine;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = BAEngine;
}
