import test from 'node:test';
import assert from 'node:assert/strict';

import { SnakeGame, COLS, ROWS, DIRECTIONS } from '../engine.js';

/** Put the snake in a known state so a single rule can be exercised. */
function setup(game, { snake, direction = 'right', food = { x: 0, y: 0 }, status = 'playing' }) {
  game.snake = snake.map((cell) => ({ ...cell }));
  game.direction = direction;
  game.queue = [];
  game.food = food;
  game.status = status;
  return game;
}

test('a fresh game is ready with a length-three snake and food off the snake', () => {
  const game = new SnakeGame({ rng: () => 0 });
  const center = Math.floor(COLS / 2);

  assert.equal(game.status, 'ready');
  assert.deepEqual(game.snake, [
    { x: center, y: center },
    { x: center - 1, y: center },
    { x: center - 2, y: center },
  ]);
  assert.equal(game.direction, 'right');
  assert.equal(game.score, 0);
  assert.equal(game.eaten, 0);
  assert.equal(game.level, 1);
  assert.equal(game.tickMs, 148);
  assert.ok(game.food, 'food should be spawned');
  assert.equal(COLS, 21);
  assert.equal(ROWS, 21);
  assert.ok(!game.snake.some((s) => s.x === game.food.x && s.y === game.food.y));
});

test('start, pause, and resume move through the right states', () => {
  const game = new SnakeGame({ rng: () => 0.5 });

  assert.equal(game.togglePause(), false);
  assert.equal(game.status, 'ready');

  game.start();
  assert.equal(game.status, 'playing');
  assert.equal(game.togglePause(), true);
  assert.equal(game.status, 'paused');
  assert.equal(game.togglePause(), true);
  assert.equal(game.status, 'playing');

  game.pause();
  assert.equal(game.status, 'paused');
  game.start();
  assert.equal(game.status, 'playing');
});

test('a step moves the head one cell and drops the tail without growing', () => {
  const game = setup(new SnakeGame(), {
    snake: [{ x: 5, y: 5 }, { x: 4, y: 5 }, { x: 3, y: 5 }],
    direction: 'right',
  });

  const result = game.step();

  assert.equal(result.event, 'move');
  assert.deepEqual(game.snake, [
    { x: 6, y: 5 },
    { x: 5, y: 5 },
    { x: 4, y: 5 },
  ]);
  assert.equal(game.score, 0);
});

test('stepping while paused or ready does nothing', () => {
  const game = new SnakeGame({ rng: () => 0.5 });
  const before = game.snake.map((cell) => ({ ...cell }));

  assert.equal(game.step().event, 'idle');
  assert.deepEqual(game.snake, before);

  game.start();
  game.pause();
  const paused = game.snake.map((cell) => ({ ...cell }));
  assert.equal(game.step().event, 'idle');
  assert.deepEqual(game.snake, paused);
});

test('the snake cannot reverse directly into itself', () => {
  const game = new SnakeGame({ rng: () => 0.5 });
  game.start();

  assert.equal(game.setDirection('left'), false);
  assert.equal(game.direction, 'right');
  assert.deepEqual(game.queue, []);
});

test('unknown or duplicate directions are ignored', () => {
  const game = new SnakeGame({ rng: () => 0.5 });
  game.start();

  assert.equal(game.setDirection('northwest'), false);
  assert.equal(game.setDirection('right'), false);
  assert.equal(game.setDirection('up'), true);
  assert.equal(game.setDirection('up'), false);
  assert.deepEqual(game.queue, [DIRECTIONS.up]);
});

test('direction inputs queue in order and at most two turns are buffered', () => {
  const game = new SnakeGame({ rng: () => 0.5 });
  game.food = { x: 0, y: 0 };
  game.start();

  assert.equal(game.setDirection('up'), true);
  assert.equal(game.setDirection('left'), true);
  assert.equal(game.setDirection('down'), false);
  assert.equal(game.queue.length, 2);

  game.step();
  assert.equal(game.direction, 'up');

  game.step();
  assert.equal(game.direction, 'left');
  assert.deepEqual(game.queue, []);
});

test('eating a berry grows the snake, adds ten points, and moves the food', () => {
  const game = new SnakeGame({ rng: () => 0 });
  game.start();
  game.food = { x: 11, y: 10 }; // directly ahead of the starting head

  const result = game.step();

  assert.equal(result.event, 'eat');
  assert.deepEqual(result.eatenFood, { x: 11, y: 10 });
  assert.equal(game.score, 10);
  assert.equal(game.eaten, 1);
  assert.deepEqual(game.snake, [
    { x: 11, y: 10 },
    { x: 10, y: 10 },
    { x: 9, y: 10 },
    { x: 8, y: 10 },
  ]);
  assert.ok(game.food);
  assert.ok(!game.snake.some((s) => s.x === game.food.x && s.y === game.food.y));
});

test('new food never lands on the snake across many spawns', () => {
  const game = new SnakeGame({ rng: () => 0.999 });
  game.start();
  // Grow down the board so the free cells change every time.
  for (let i = 0; i < 8; i += 1) {
    const head = game.snake[0];
    game.food = { x: head.x, y: head.y + 1 };
    game.direction = 'down';
    game.queue = [];
    assert.equal(game.step().event, 'eat');
    assert.ok(!game.snake.some((s) => s.x === game.food.x && s.y === game.food.y));
    assert.notEqual(game.food, null);
  }
});

test('hitting any wall ends the game and leaves the snake in bounds', () => {
  const cases = [
    { head: { x: 0, y: 5 }, tail: [{ x: 1, y: 5 }, { x: 2, y: 5 }], direction: 'left' },
    { head: { x: COLS - 1, y: 5 }, tail: [{ x: COLS - 2, y: 5 }, { x: COLS - 3, y: 5 }], direction: 'right' },
    { head: { x: 5, y: 0 }, tail: [{ x: 5, y: 1 }, { x: 5, y: 2 }], direction: 'up' },
    { head: { x: 5, y: ROWS - 1 }, tail: [{ x: 5, y: ROWS - 2 }, { x: 5, y: ROWS - 3 }], direction: 'down' },
  ];

  for (const testCase of cases) {
    const game = setup(new SnakeGame(), {
      snake: [testCase.head, ...testCase.tail],
      direction: testCase.direction,
      food: { x: 10, y: 10 },
    });

    const result = game.step();

    assert.equal(result.event, 'over', `moving ${testCase.direction} into the wall`);
    assert.equal(game.status, 'over');
    assert.deepEqual(game.snake[0], testCase.head);
  }
});

test('running into the body ends the game', () => {
  const game = setup(new SnakeGame(), {
    snake: [
      { x: 5, y: 5 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 5 },
      { x: 4, y: 4 },
    ],
    direction: 'left',
    food: { x: 10, y: 10 },
  });

  const result = game.step();

  assert.equal(result.event, 'over');
  assert.equal(game.status, 'over');
  assert.deepEqual(game.snake[0], { x: 5, y: 5 });
});

test('following your own tail into the cell it is vacating is legal', () => {
  const game = setup(new SnakeGame(), {
    snake: [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 6, y: 6 },
      { x: 5, y: 6 },
    ],
    direction: 'down',
    food: { x: 10, y: 10 },
  });

  const result = game.step();

  assert.equal(result.event, 'move');
  assert.equal(game.status, 'playing');
  assert.deepEqual(game.snake, [
    { x: 5, y: 6 },
    { x: 5, y: 5 },
    { x: 6, y: 5 },
    { x: 6, y: 6 },
  ]);
});

test('levels up every four berries and caps the pace at level nine', () => {
  const game = new SnakeGame({ cols: 80, rows: 20, rng: () => 0.5 });
  const milestones = new Map([
    [3, { level: 1, tickMs: 148 }],
    [4, { level: 2, tickMs: 139 }],
    [8, { level: 3, tickMs: 130 }],
    [32, { level: 9, tickMs: 76 }],
    [36, { level: 9, tickMs: 76 }],
  ]);
  game.start();

  for (let eaten = 1; eaten <= 36; eaten += 1) {
    const head = game.snake[0];
    game.food = { x: head.x + 1, y: head.y };
    game.direction = 'right';
    game.queue = [];
    assert.equal(game.step().event, 'eat');
    assert.equal(game.eaten, eaten);
    assert.equal(game.score, eaten * 10);

    const expected = milestones.get(eaten);
    if (expected) {
      assert.equal(game.level, expected.level, `level after ${eaten} berries`);
      assert.equal(game.tickMs, expected.tickMs, `tickMs after ${eaten} berries`);
    }
  }
});

test('filling the board wins the game', () => {
  const game = setup(new SnakeGame({ cols: 3, rows: 3, rng: () => 0.5 }), {
    snake: [
      { x: 1, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 1 },
      { x: 2, y: 0 },
      { x: 1, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
    ],
    direction: 'left',
    food: { x: 0, y: 2 },
  });

  const result = game.step();

  assert.equal(result.event, 'won');
  assert.equal(game.status, 'won');
  assert.equal(game.score, 10);
  assert.equal(game.snake.length, 9);
  assert.equal(game.food, null);
});

test('starting after a loss resets the run and begins playing', () => {
  const game = setup(new SnakeGame(), {
    snake: [{ x: COLS - 1, y: 5 }, { x: COLS - 2, y: 5 }, { x: COLS - 3, y: 5 }],
    direction: 'right',
  });
  game.score = 120;
  game.eaten = 12;
  game.step();
  assert.equal(game.status, 'over');

  game.start();

  assert.equal(game.status, 'playing');
  assert.equal(game.score, 0);
  assert.equal(game.eaten, 0);
  assert.equal(game.snake.length, 3);
  assert.equal(game.direction, 'right');
  assert.ok(game.food);
});
