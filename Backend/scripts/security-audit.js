const fs = require('node:fs');
const path = require('node:path');

const backend = path.join(__dirname, '..');

const routeFiles = [
  'src/routes/auth.js',
  'src/routes/admin.js',
  'src/routes/works.js',
  'src/routes/field.js',
  'src/routes/dashboard.js',
  'src/routes/master-contract.js',
];

const requirements = {
  'src/routes/auth.js': ['authenticate', 'client must be web or field', 'CSRF'],
  'src/routes/admin.js': ['ADMIN', 'audit_log'],
  'src/routes/works.js': [
    'router.use(authenticate)',
    'assertWorkAccess',
    'requireRole',
  ],
  'src/routes/field.js': [
    'router.use(authenticate)',
    'assertWorkAccess',
    'requireRole',
  ],
  'src/routes/dashboard.js': [
    'router.use(authenticate)',
    "require('../auth/scope-for')",
    'parseSharedFilters',
  ],
  'src/routes/master-contract.js': [
    'router.use(authenticate)',
    'scopeFor',
    'assertAreaAccess',
  ],
};

let failures = 0;
for (const relativeFile of routeFiles) {
  const absoluteFile = path.join(backend, relativeFile);
  if (!fs.existsSync(absoluteFile)) {
    console.error(`MISSING ${relativeFile}`);
    failures += 1;
    continue;
  }
  const text = fs.readFileSync(absoluteFile, 'utf8');
  for (const required of requirements[relativeFile]) {
    if (!text.includes(required)) {
      console.error(`FAIL ${relativeFile}: missing ${required}`);
      failures += 1;
    } else {
      console.log(`PASS ${relativeFile}: ${required}`);
    }
  }
}

const appText = fs.readFileSync(path.join(backend, 'src/app.js'), 'utf8');
if (!appText.includes('assertAuthenticatedRouter')) {
  console.error('FAIL app startup does not validate route authentication rules');
  failures += 1;
} else {
  console.log('PASS app startup authentication rule validation');
}
for (const mount of [
  '/api/v1/works',
  '/api/v1/field',
  '/api/v1/dashboard',
  '/api/v1/users',
  '/api/v1/assignments',
]) {
  if (!appText.includes(mount)) {
    console.error(`FAIL app mount missing ${mount}`);
    failures += 1;
  } else {
    console.log(`PASS app mount ${mount}`);
  }
}

const apiProcess = fs.readFileSync(path.join(backend, 'src/processes/api.ts'), 'utf8');
for (const required of ['io.use', 'scopeFor', 'field_report.created', 'field_ai.result']) {
  if (!apiProcess.includes(required)) {
    console.error(`FAIL API socket access missing ${required}`);
    failures += 1;
  } else {
    console.log(`PASS API socket access ${required}`);
  }
}

if (failures) {
  console.error(`Security route audit found ${failures} failure(s)`);
  process.exitCode = 1;
} else {
  console.log('Security route audit passed static route inventory');
}
