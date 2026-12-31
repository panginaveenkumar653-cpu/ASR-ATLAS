require('dotenv').config();

const readline = require('node:readline/promises');
const { z } = require('zod');
const pool = require('../src/db/pool');
const { hashPassword, validatePassword } = require('../src/auth/passwords');

const roles = ['EA', 'AE_AEE', 'DEE', 'EE', 'DISTRICT_OFFICER', 'ADMIN'];
const accountSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  fullName: z.string().trim().min(1).max(200),
  role: z.enum(roles),
  mandalId: z.string().regex(/^[1-9]\d*$/).nullable(),
  gpId: z.string().regex(/^[1-9]\d*$/).nullable(),
  departmentId: z.string().regex(/^[1-9]\d*$/).nullable(),
}).superRefine((account, context) => {
  if (account.role === 'EA' && !account.gpId) {
    context.addIssue({ code: 'custom', path: ['gpId'], message: 'EA requires a GP jurisdiction' });
  }
  if (['AE_AEE', 'DEE', 'EE'].includes(account.role)) {
    if (!account.mandalId) {
      context.addIssue({ code: 'custom', path: ['mandalId'], message: 'Reviewer requires a mandal jurisdiction' });
    }
    if (!account.departmentId) {
      context.addIssue({ code: 'custom', path: ['departmentId'], message: 'Reviewer requires a department' });
    }
  }
});

function question(label) {
  const interfaceInstance = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return interfaceInstance.question(label).finally(() => interfaceInstance.close());
}

function hiddenQuestion(label) {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
    throw new Error('Password entry requires an interactive terminal');
  }
  return new Promise((resolve, reject) => {
    process.stdout.write(label);
    let value = '';
    const restore = () => {
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdin.removeListener('data', onData);
    };
    const onData = (chunk) => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          restore();
          reject(new Error('Password entry cancelled'));
          return;
        }
        if (character === '\r' || character === '\n') {
          restore();
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (character === '\u0008' || character === '\u007f') {
          value = value.slice(0, -1);
        } else if (character >= ' ') {
          value += character;
        }
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

async function askNullable(label) {
  const value = (await question(label)).trim();
  return value || null;
}

async function main() {
  const email = await question('Email: ');
  const fullName = await question('Full name: ');
  const role = (await question(`Role (${roles.join(', ')}): `)).trim();
  let mandalId = null;
  let gpId = null;
  let departmentId = null;

  if (role === 'EA') {
    gpId = await askNullable('Jurisdiction GP ID: ');
  } else if (['AE_AEE', 'DEE', 'EE'].includes(role)) {
    mandalId = await askNullable('Jurisdiction mandal ID: ');
    departmentId = await askNullable('Department ID: ');
  }

  const input = accountSchema.parse({
    email,
    fullName,
    role,
    mandalId,
    gpId,
    departmentId,
  });
  const password = await hiddenQuestion('Password (input hidden): ');
  const confirmation = await hiddenQuestion('Confirm password (input hidden): ');
  validatePassword(password);
  if (password !== confirmation) {
    throw new Error('Passwords do not match');
  }

  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let areaTable = null;
    let areaId = null;
    if (input.gpId) {
      areaTable = 'gram_panchayats';
      areaId = input.gpId;
    } else if (input.mandalId) {
      areaTable = 'mandals';
      areaId = input.mandalId;
    }
    if (areaTable) {
      const area = await client.query(
        `SELECT id FROM ${areaTable} WHERE id = $1 FOR KEY SHARE`,
        [areaId],
      );
      if (!area.rowCount) {
        throw new Error('Jurisdiction was not found');
      }
    }
    if (input.departmentId) {
      const department = await client.query(
        'SELECT id FROM departments WHERE id = $1 FOR KEY SHARE',
        [input.departmentId],
      );
      if (!department.rowCount) {
        throw new Error('Department was not found');
      }
    }

    const created = await client.query(
      `INSERT INTO users (email, full_name, password_hash, role_id)
       SELECT $1, $2, $3, roles.id
       FROM roles
       WHERE roles.code = $4
       RETURNING id::text AS id, email`,
      [input.email, input.fullName, passwordHash, input.role],
    );
    if (!created.rowCount) {
      throw new Error('Role was not found; run migrations before creating users');
    }
    if (areaTable) {
      await client.query(
        `INSERT INTO jurisdictions
           (user_id, mandal_id, gp_id, department_id, is_test)
         SELECT $1, $2, $3, $4, false`,
        [created.rows[0].id, input.mandalId, input.gpId, input.departmentId],
      );
    }
    await client.query(
      `INSERT INTO audit_log
         (entity_type, entity_id, action, new_values)
       VALUES ('user', $1, 'USER_CREATED', $2::jsonb)`,
      [
        created.rows[0].id,
        JSON.stringify({
          email: created.rows[0].email,
          fullName: input.fullName,
          role: input.role,
          mandalId: input.mandalId,
          gpId: input.gpId,
          departmentId: input.departmentId,
        }),
      ],
    );
    await client.query('COMMIT');
    process.stdout.write(`Created ${input.role} account ${created.rows[0].email}\n`);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
