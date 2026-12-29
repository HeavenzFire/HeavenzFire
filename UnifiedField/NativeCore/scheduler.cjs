'use strict';
class SequentialScheduler {
  #tail = Promise.resolve();
  #submitted = 0;
  #completed = 0;
  #active = false;
  submit(task, metadata = {}) {
    if (typeof task !== 'function') return Promise.reject(new TypeError('task must be a function'));
    const id = ++this.#submitted;
    const run = this.#tail.then(async () => {
      this.#active = true;
      try { const result = await task(); this.#completed++; return { id, ok: true, result, metadata }; }
      catch (error) { this.#completed++; return { id, ok: false, error: { name: error?.name || 'Error', message: error?.message || String(error) }, metadata }; }
      finally { this.#active = false; }
    });
    this.#tail = run.then(() => undefined, () => undefined);
    return run;
  }
  async drain() { await this.#tail; return this.snapshot(); }
  snapshot() { return Object.freeze({ concurrency: 1, submitted: this.#submitted, completed: this.#completed, active: this.#active, pending: this.#submitted - this.#completed - (this.#active ? 1 : 0) }); }
}
module.exports = { SequentialScheduler };
