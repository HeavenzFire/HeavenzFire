'use strict';

module.exports = {
  ...require('./identity.cjs'),
  ...require('./policy.cjs'),
  ...require('./registry.cjs'),
  ...require('./auth.cjs'),
  ...require('./client.cjs')
};
