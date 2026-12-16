export const COLS = 21;
export const ROWS = 21;

export const DIRECTIONS = Object.freeze({
  up: Object.freeze({ name: 'up', x: 0, y: -1 }),
  down: Object.freeze({ name: 'down', x: 0, y: 1 }),
  left: Object.freeze({ name: 'left', x: -1, y: 0 }),
  right: Object.freeze({ name: 'right', x: 1, y: 0 }),
});

export const POINTS_PER_BERRY = 10;
export const MAX_LEVEL = 9;

const BERRIES_PER_LEVEL = 4;
const BASE_TICK_MS = 148;
const LEVEL_STEP_MS = 9;
const MAX_QUEUED_TURNS = 2;

export class SnakeGame {
  constructor({ cols = COLS, rows = ROWS, rng = Math.random } = {}) {
    this.cols = cols;
    this.rows = rows;
    this.rng = rng;
    this.reset();
  }

  reset() {
    const cx = Math.max(2, Math.floor(this.cols / 2));
    const cy = Math.floor(this.rows / 2);

    this.snake = [
      { x: cx, y: cy },
      { x: cx - 1, y: cy },
      { x: cx - 2, y: cy },
    ];
    this.direction = 'right';
    this.queue = [];
    this.score = 0;
    this.eaten = 0;
    this.status = 'ready';
    this.food = null;
    this.spawnFood();
    return this;
  }

  get length() {
    return this.snake.length;
  }

  get level() {
    return Math.min(MAX_LEVEL, 1 + Math.floor(this.eaten / BERRIES_PER_LEVEL));
  }

  get tickMs() {
    return BASE_TICK_MS - (this.level - 1) * LEVEL_STEP_MS;
  }

  start() {
    if (this.status === 'over' || this.status === 'won') this.reset();
    if (this.status === 'ready' || this.status === 'paused') {
      this.status = 'playing';
      return true;
    }
    return false;
  }

  pause() {
    if (this.status !== 'playing') return false;
    this.status = 'paused';
    return true;
  }

  togglePause() {
    if (this.status === 'playing') {
      this.status = 'paused';
      return true;
    }
    if (this.status === 'paused') {
      this.status = 'playing';
      return true;
    }
    return false;
  }

  setDirection(name) {
    const next = DIRECTIONS[name];
    if (!next) return false;

    const last = this.queue.length
      ? this.queue[this.queue.length - 1]
      : DIRECTIONS[this.direction];

    const isSame = next.x === last.x && next.y === last.y;
    const isOpposite = next.x === -last.x && next.y === -last.y;
    if (isSame || isOpposite) return false;
    if (this.queue.length >= MAX_QUEUED_TURNS) return false;

    this.queue.push(next);
    return true;
  }

  spawnFood() {
    const occupied = new Set(this.snake.map((cell) => `${cell.x},${cell.y}`));
    const free = [];

    for (let y = 0; y < this.rows; y += 1) {
      for (let x = 0; x < this.cols; x += 1) {
        if (!occupied.has(`${x},${y}`)) free.push({ x, y });
      }
    }

    if (free.length === 0) {
      this.food = null;
      return null;
    }

    const index = Math.min(free.length - 1, Math.max(0, Math.floor(this.rng() * free.length)));
    this.food = free[index];
    return this.food;
  }

  step() {
    if (this.status !== 'playing') return { event: 'idle' };

    if (this.queue.length > 0) {
      this.direction = this.queue.shift().name;
    }

    const heading = DIRECTIONS[this.direction];
    const head = this.snake[0];
    const nextHead = { x: head.x + heading.x, y: head.y + heading.y };

    const hitWall =
      nextHead.x < 0 ||
      nextHead.x >= this.cols ||
      nextHead.y < 0 ||
      nextHead.y >= this.rows;

    if (hitWall) {
      this.status = 'over';
      return { event: 'over' };
    }

    const eating =
      this.food !== null &&
      nextHead.x === this.food.x &&
      nextHead.y === this.food.y;

    // The tail cell is vacated on a normal move, so it is only an obstacle while growing.
    const body = eating ? this.snake : this.snake.slice(0, -1);
    if (body.some((cell) => cell.x === nextHead.x && cell.y === nextHead.y)) {
      this.status = 'over';
      return { event: 'over' };
    }

    const eatenFood = eating ? { ...this.food } : null;
    this.snake.unshift(nextHead);

    if (eating) {
      this.score += POINTS_PER_BERRY;
      this.eaten += 1;

      if (this.snake.length === this.cols * this.rows) {
        this.status = 'won';
        this.food = null;
        return { event: 'won', eatenFood, score: this.score, level: this.level };
      }

      this.spawnFood();
      return { event: 'eat', eatenFood, score: this.score, level: this.level };
    }

    this.snake.pop();
    return { event: 'move' };
  }
}
