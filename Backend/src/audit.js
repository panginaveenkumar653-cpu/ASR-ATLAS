async function writeAudit(client, {
  actorUserId,
  entityType,
  entityId,
  action,
  oldValues = null,
  newValues = null,
}) {
  await client.query(
    `INSERT INTO audit_log
       (actor_user_id, entity_type, entity_id, action, old_values, new_values)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
    [
      actorUserId,
      entityType,
      String(entityId),
      action,
      oldValues === null ? null : JSON.stringify(oldValues),
      newValues === null ? null : JSON.stringify(newValues),
    ],
  );
}

async function writeCorrection(client, {
  entityType,
  entityId,
  fieldName,
  oldValue,
  newValue,
  reason,
  correctedBy,
}) {
  await client.query(
    `INSERT INTO corrections
       (entity_type, entity_id, field_name, old_value, new_value, reason, corrected_by)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`,
    [
      entityType,
      String(entityId),
      fieldName,
      JSON.stringify(oldValue),
      JSON.stringify(newValue),
      reason,
      correctedBy,
    ],
  );
}

module.exports = { writeAudit, writeCorrection };
