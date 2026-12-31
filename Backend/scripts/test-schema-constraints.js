require('dotenv').config();

const { Pool } = require('pg');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

async function expectRejected(client, label, sql, values = []) {
  await client.query('SAVEPOINT constraint_test');
  try {
    await client.query(sql, values);
    throw new Error(`Constraint test failed: ${label} was accepted`);
  } catch (error) {
    if (error.message.startsWith('Constraint test failed:')) {
      throw error;
    }
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT constraint_test');
  }
  console.log(`PASS ${label}`);
}

async function main() {
  if (!testDatabaseUrl) {
    console.log('SKIP: TEST_DATABASE_URL is not configured');
    return;
  }
  const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
  if (!/(^|[_-])test($|[_-])/i.test(databaseName)) {
    throw new Error('TEST_DATABASE_URL must point to a test database');
  }

  const pool = new Pool({
    connectionString: testDatabaseUrl,
    ssl: process.env.PGSSL === 'true' ? true : undefined,
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const role = await client.query(
      `INSERT INTO roles (code)
       VALUES ('ADMIN')
       ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code
       RETURNING id`,
    );
    const user = await client.query(
      `INSERT INTO users (email, full_name, password_hash, role_id, is_test)
       VALUES ('constraint-user@test.invalid', 'Constraint User',
               '$2a$12$test-only-not-a-password', $1, true)
       ON CONFLICT (lower(email)) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [role.rows[0].id],
    );
    const mandal = await client.query(
      `INSERT INTO mandals (name) VALUES ('Constraint Mandal')
       RETURNING id`,
    );
    const gp = await client.query(
      `INSERT INTO gram_panchayats (name, mandal_id)
       VALUES ('Constraint GP', $1)
       RETURNING id`,
      [mandal.rows[0].id],
    );
    const habitation = await client.query(
      `INSERT INTO habitations (name, gram_panchayat_id, geom, location, is_test)
       VALUES ('Constraint Habitation', $1,
               ST_SetSRID(ST_MakePoint(82.0, 18.0), 4326),
               ST_SetSRID(ST_MakePoint(82.0, 18.0), 4326), true)
       RETURNING id`,
      [gp.rows[0].id],
    );
    const road = await client.query(
      `INSERT INTO roads (name, geom, is_test)
       VALUES ('Constraint Road',
               ST_GeomFromText(
                 'MULTILINESTRING((82.0 18.0,82.1 18.1))',
                 4326
               ), true)
       RETURNING id`,
    );
    const asset = await client.query(
      `INSERT INTO assets (name, geom, is_test)
       VALUES ('Constraint Asset',
               ST_SetSRID(ST_MakePoint(82.2, 18.2), 4326), true)
       RETURNING id`,
    );
    const work = await client.query(
      `INSERT INTO works
         (work_number, name, road_id, source_status, is_test, created_by)
       VALUES ('TEST-CONSTRAINT-WORK', 'Constraint Work', $1,
               'In progress', true, $2)
       RETURNING id`,
      [road.rows[0].id, user.rows[0].id],
    );
    await client.query(
      `INSERT INTO fixed_viewpoints
         (work_id, name, location, created_by)
       VALUES ($1, 'Constraint Viewpoint',
               ST_SetSRID(ST_MakePoint(82.0, 18.0), 4326), $2)
       RETURNING id`,
      [work.rows[0].id, user.rows[0].id],
    );

    await expectRejected(
      client,
      'work progress outside 0-100',
      `INSERT INTO work_updates
         (work_id, progress_percent, submitted_by)
       VALUES ($1, 101, $2)`,
      [work.rows[0].id, user.rows[0].id],
    );

    await expectRejected(
      client,
      'work linked to both road and asset',
      `INSERT INTO works
         (work_number, name, road_id, asset_id, is_test, created_by)
       VALUES ('TEST-BOTH', 'Both', $1, $2, true, $3)`,
      [road.rows[0].id, asset.rows[0].id, user.rows[0].id],
    );

    await expectRejected(
      client,
      'source ID may repeat',
      `INSERT INTO roads (name, source_id, is_test)
       VALUES ('Repeated Source 1', 'repeat-source-id', true)
       ON CONFLICT DO NOTHING`,
    );
    await client.query(
      `INSERT INTO roads (name, source_id, is_test)
       VALUES ('Repeated Source 2', 'repeat-source-id', true)`,
    );
    console.log('PASS source ID repetition is allowed');

    await expectRejected(
      client,
      'duplicate source app_id is rejected only within one pack',
      `INSERT INTO roads (name, source_pack, app_id, is_test)
       VALUES ('Duplicate App ID', 'test-pack', 'duplicate-app-id', true)`,
    );
    await client.query(
      `INSERT INTO roads (name, source_pack, app_id, is_test)
       VALUES ('Duplicate App ID', 'test-pack', 'duplicate-app-id', true)`,
    );
    await expectRejected(
      client,
      'duplicate pack app_id',
      `INSERT INTO roads (name, source_pack, app_id, is_test)
       VALUES ('Duplicate App ID 2', 'test-pack', 'duplicate-app-id', true)`,
    );

    await expectRejected(
      client,
      'halted field report missing reason and owner',
      `INSERT INTO field_reports
         (report_uuid, work_id, viewpoint_id, submitted_by, device_time,
          work_status)
       VALUES (gen_random_uuid(), $1,
               (SELECT id FROM fixed_viewpoints LIMIT 1),
               $2, now(), 'Halted')`,
      [work.rows[0].id, user.rows[0].id],
    );

    await expectRejected(
      client,
      'approved handover missing document reference',
      `WITH request AS (
         INSERT INTO handover_requests (work_id, requested_by)
         VALUES ($1, $2)
         RETURNING id
       )
       INSERT INTO handovers
         (request_id, decision, transferred_on, proof_file_id, decided_by)
       SELECT id, 'APPROVED', '2027-01-10', NULL, $2
       FROM request`,
      [work.rows[0].id, user.rows[0].id],
    );

    await expectRejected(
      client,
      'officer assignment overlap',
      `INSERT INTO officer_assignments
         (work_id, user_id, action, role, valid_from, valid_to, created_by)
       VALUES ($1, $2, 'GRANT', 'EA',
               '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', $2)`,
      [work.rows[0].id, user.rows[0].id],
    );
    await client.query(
      `INSERT INTO officer_assignments
         (work_id, user_id, action, role, valid_from, valid_to, created_by)
       VALUES ($1, $2, 'GRANT', 'EA',
               '2027-01-01T00:00:00Z', '2027-02-01T00:00:00Z', $2)`,
      [work.rows[0].id, user.rows[0].id],
    );
    await expectRejected(
      client,
      'officer assignment overlapping role',
      `INSERT INTO officer_assignments
         (work_id, user_id, action, role, valid_from, valid_to, created_by)
       VALUES ($1, $2, 'GRANT', 'EA',
               '2027-01-15T00:00:00Z', '2027-03-01T00:00:00Z', $2)`,
      [work.rows[0].id, user.rows[0].id],
    );

    await client.query(
      `INSERT INTO work_habitations
         (work_id, habitation_id, action, created_by)
       VALUES ($1, $2, 'LINK', $3)
       ON CONFLICT (work_id, habitation_id) DO NOTHING`,
      [work.rows[0].id, habitation.rows[0].id, user.rows[0].id],
    );
    await expectRejected(
      client,
      'work-habitation pair duplicate',
      `INSERT INTO work_habitations
         (work_id, habitation_id, action, created_by)
       VALUES ($1, $2, 'LINK', $3)`,
      [work.rows[0].id, habitation.rows[0].id, user.rows[0].id],
    );

    await client.query(
      `INSERT INTO bills (work_id, claim_amount, created_by)
       VALUES ($1, '100.00', $2)
       RETURNING id`,
      [work.rows[0].id, user.rows[0].id],
    );
    const billId = (await client.query(
      'SELECT id FROM bills WHERE work_id = $1 ORDER BY id DESC LIMIT 1',
      [work.rows[0].id],
    )).rows[0].id;
    await expectRejected(
      client,
      'bill payment belongs to no bill',
      `INSERT INTO payments (bill_id, amount, recorded_by)
       VALUES (999999999, '1.00', $1)`,
      [user.rows[0].id],
    );

    await client.query(
      `INSERT INTO status_map
         (source_text, app_status, agreed_by, agreed_on, is_test)
       VALUES ('Unknown source text', NULL, $1, NULL, true)
       ON CONFLICT (source_pack, source_text) DO NOTHING`,
      [user.rows[0].id],
    );
    console.log('PASS official-status unknowns remain unmapped');

    await client.query(
      `INSERT INTO review_decisions
         (report_id, work_id, submission_type, submission_id,
          decision, decided_by)
       VALUES (gen_random_uuid(), $1, 'WORK_UPDATE', 1,
               'APPROVED', $2)`,
      [work.rows[0].id, user.rows[0].id],
    );
    await expectRejected(
      client,
      'review_decision update is append-only',
      `UPDATE review_decisions
       SET decision = 'REJECTED'
       WHERE work_id = $1`,
      [work.rows[0].id],
    );

    await expectRejected(
      client,
      'audit_log delete is append-only',
      `DELETE FROM audit_log WHERE id IS NOT NULL`,
    );

    await client.query('ROLLBACK');
    console.log('PASS schema constraint suite completed');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
