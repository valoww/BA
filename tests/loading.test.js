const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('index.html charge les scripts classiques dans le bon ordre', () => {
  const html = read('index.html');
  const engine = html.indexOf('<script src="engine.js"></script>');
  const game = html.indexOf('<script src="game.js"></script>');
  assert.ok(engine >= 0);
  assert.ok(game > engine);
  assert.equal(html.includes('type="module"'), false);
});

function createContext2d() {
  const gradient = () => ({ addColorStop() {} });
  const target = {
    createLinearGradient: gradient,
    createRadialGradient: gradient,
  };
  return new Proxy(target, {
    get(object, property) {
      if (property in object) {
        return object[property];
      }
      return () => {};
    },
    set(object, property, value) {
      object[property] = value;
      return true;
    },
  });
}

test('le bouton démarrer fonctionne avec les scripts classiques', () => {
  const context2d = createContext2d();
  const elements = new Map();
  const document = {
    pointerLockElement: null,
    hidden: false,
    querySelector(selector) {
      return elements.get(selector.slice(1));
    },
    addEventListener() {},
    exitPointerLock() {
      this.pointerLockElement = null;
    },
  };
  const ids = [
    'game',
    'health',
    'health-bar',
    'ammo',
    'wave',
    'score',
    'combo',
    'dash',
    'announce',
    'damage-flash',
    'hud',
    'final-score',
    'final-wave',
    'final-kills',
    'start',
    'resume',
    'restart',
    'menu',
    'pause',
    'gameover',
  ];

  for (const id of ids) {
    const listeners = new Map();
    const classes = new Set(['pause', 'gameover'].includes(id) ? ['hidden'] : []);
    const element = {
      id,
      style: {},
      textContent: '',
      classList: {
        toggle(name, force) {
          if (force) {
            classes.add(name);
          } else {
            classes.delete(name);
          }
        },
        contains(name) {
          return classes.has(name);
        },
      },
      addEventListener(type, handler) {
        listeners.set(type, handler);
      },
      click() {
        listeners.get('click')?.();
      },
      requestPointerLock() {
        document.pointerLockElement = element;
      },
    };
    if (id === 'game') {
      element.getContext = () => context2d;
    }
    elements.set(id, element);
  }

  const context = vm.createContext({
    window: {
      innerWidth: 960,
      innerHeight: 540,
      addEventListener() {},
    },
    document,
    requestAnimationFrame() {},
    console,
  });
  vm.runInContext(read('engine.js'), context);
  vm.runInContext(read('game.js'), context);
  elements.get('start').click();

  assert.equal(elements.get('menu').classList.contains('hidden'), true);
  assert.equal(elements.get('hud').classList.contains('hidden'), false);
  assert.equal(document.pointerLockElement, elements.get('game'));
});
