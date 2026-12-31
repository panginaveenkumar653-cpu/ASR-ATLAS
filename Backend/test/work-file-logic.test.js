const test = require('node:test');
const assert = require('node:assert/strict');
const {
  appStatus,
  buildBrief,
  summarizeMoney,
} = require('../src/routes/work-file-logic');

function certifiedBill(overrides = {}) {
  return {
    id: '1',
    billReference: 'B-1',
    gross: '120.00',
    state: 'CERTIFIED',
    netAmountPassed: '100.00',
    certifiedDate: '2026-01-01',
    paymentsKnown: true,
    payments: [],
    desk: 'Treasury',
    ...overrides,
  };
}

test('computes a part-paid bill pending amount from its payments', () => {
  const result = summarizeMoney([certifiedBill({
    payments: [{ id: 'p1', amount: '40.00' }],
  })]);
  assert.equal(result.bills[0].pending, '60.00');
  assert.equal(result.totalPending, '60.00');
});

test('fully paid bills with two payments are counted once', () => {
  const result = summarizeMoney([certifiedBill({
    payments: [
      { id: 'p1', amount: '40.00' },
      { id: 'p2', amount: '60.00' },
    ],
  })]);
  assert.equal(result.bills.length, 1);
  assert.equal(result.bills[0].pending, '0.00');
  assert.equal(result.totalPending, '0.00');
});

test('a work linked to three villages contributes its bill only once to totals', () => {
  const bill = certifiedBill();
  const villageJoinedRows = [
    { ...bill, village: 'Village 1' },
    { ...bill, village: 'Village 2' },
    { ...bill, village: 'Village 3' },
  ];
  const result = summarizeMoney(villageJoinedRows);
  assert.equal(result.bills.length, 1);
  assert.equal(result.totalPending, '100.00');
});

test('known zero payments produce the full certified balance', () => {
  const result = summarizeMoney([certifiedBill({ paymentsKnown: true })]);
  assert.equal(result.bills[0].pending, '100.00');
  assert.deepEqual(result.bills[0].missing, []);
});

test('unknown zero-payment history produces null and identifies payments as missing', () => {
  const result = summarizeMoney([certifiedBill({ paymentsKnown: false })]);
  assert.equal(result.bills[0].pending, null);
  assert.deepEqual(result.bills[0].missing, ['payments']);
  assert.equal(result.totalPending, null);
});

test('reports negative pending balances without clamping overpayment', () => {
  const result = summarizeMoney([certifiedBill({
    payments: [{ id: 'p1', amount: '105.00' }],
  })]);
  assert.equal(result.bills[0].pending, '-5.00');
  assert.deepEqual(result.bills[0].flags, ['Overpaid, check data']);
});

test('keeps uncertified claims separate from certified totals', () => {
  const result = summarizeMoney([
    certifiedBill({ payments: [{ id: 'p1', amount: '20.00' }] }),
    certifiedBill({
      id: '2',
      state: 'SUBMITTED',
      netAmountPassed: null,
      certifiedDate: null,
      gross: '50.00',
    }),
  ]);
  assert.equal(result.totalPending, '80.00');
  assert.deepEqual(result.uncertifiedClaims, [{
    billId: '2',
    gross: '50.00',
    state: 'SUBMITTED',
  }]);
});

test('only a recorded transfer document sets the handed-over app status', () => {
  assert.equal(appStatus({
    progressPercent: '100.00',
    mappedStatus: 'In progress',
    transferDocumentRecorded: false,
  }), 'Completed, handover pending');
  assert.equal(appStatus({
    progressPercent: '100.00',
    mappedStatus: 'In progress',
    transferDocumentRecorded: true,
  }), 'Handed over');
});

test('unpaid bills remain pending after handover', () => {
  const result = summarizeMoney([certifiedBill({ payments: [] })]);
  const status = appStatus({
    progressPercent: '100',
    transferDocumentRecorded: true,
  });
  assert.equal(status, 'Handed over');
  assert.equal(result.bills[0].pending, '100.00');
});

test('brief parts report missing field names and do not infer missing values', () => {
  const brief = buildBrief({
    work: {
      grant: null,
      sanctionedAmount: '100.00',
      agreementNumber: null,
      agreementAmount: null,
      contractor: null,
      originalTargetDate: null,
      progressPercent: null,
      appStatus: null,
      transferredOn: null,
      pendingReport: null,
      department: null,
      officers: null,
    },
    lastAcceptedReport: null,
    openIssues: 0,
    waitingBills: 0,
  });
  assert.deepEqual(brief.promised.missing, [
    'grant',
    'agreementNumber',
    'agreementAmount',
    'contractor',
    'originalTargetDate',
  ]);
  assert.ok(brief.delivered.missing.includes('progressPercent'));
  assert.ok(brief.responsible.missing.includes('department'));
});
