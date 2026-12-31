const pool = require('../db/pool');
const { assertAreaAccess } = require('../auth/area-access');

function authorizeArea(resolveTarget) {
  if (typeof resolveTarget !== 'function') {
    throw new TypeError('authorizeArea requires a target resolver');
  }

  return async (request, _response, next) => {
    try {
      const target = await resolveTarget(request);
      await assertAreaAccess(pool, request.user, target);
      next();
    } catch (error) {
      next(error);
    }
  };
}

module.exports = { authorizeArea };
