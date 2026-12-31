const { HttpError } = require('../errors');

function validateAssignmentForRole(role, mandalId, gpId) {
  const hasMandal = mandalId !== null && mandalId !== undefined;
  const hasGp = gpId !== null && gpId !== undefined;

  if (hasMandal === hasGp) {
    throw new HttpError(400, 'Provide exactly one of mandalId or gpId');
  }
  if (role === 'ADMIN') {
    throw new HttpError(400, 'ADMIN users do not receive area assignments');
  }
  if (['FIELD_OFFICER', 'EA'].includes(role) && !hasGp) {
    throw new HttpError(400, `${role} assignments must target a gram panchayat`);
  }
  if (['APPROVER', 'AE_AEE', 'DEE', 'EE'].includes(role) && !hasMandal) {
    throw new HttpError(400, `${role} assignments must target a mandal`);
  }
  if (!['FIELD_OFFICER', 'EA', 'APPROVER', 'AE_AEE', 'DEE', 'EE'].includes(role)) {
    throw new HttpError(400, 'Unsupported user role');
  }
}

module.exports = { validateAssignmentForRole };
