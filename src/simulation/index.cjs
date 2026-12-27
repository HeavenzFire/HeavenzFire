'use strict';

const deterministic = require('./deterministic.cjs');
const runner = require('./runner.cjs');
const visual = require('./visual-diff.cjs');
const fuzz = require('./fuzz.cjs');

module.exports = { ...deterministic, ...runner, ...visual, ...fuzz };
