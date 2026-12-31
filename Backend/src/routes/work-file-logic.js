function decimalCents(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) {
    throw new Error('Database returned an invalid decimal amount');
  }
  const whole = BigInt(match[2]);
  const fraction = BigInt((match[3] || '').padEnd(2, '0'));
  const cents = whole * 100n + fraction;
  return match[1] === '-' ? -cents : cents;
}

function centsDecimal(value) {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function appStatus({ progressPercent, mappedStatus, transferDocumentRecorded }) {
  if (transferDocumentRecorded) {
    return 'Handed over';
  }
  if (progressPercent !== null && progressPercent !== undefined
    && Number(progressPercent) === 100) {
    return 'Completed, handover pending';
  }
  return mappedStatus ?? null;
}

function summarizeMoney(bills) {
  const billsById = new Map(bills.map((bill) => [bill.id, bill]));
  let totalPending = 0n;
  let hasUnknownPayments = false;
  const uncertifiedClaims = [];
  const result = [...billsById.values()].map((bill) => {
    const payments = bill.payments || [];
    const paymentsKnown = Boolean(bill.paymentsKnown) || payments.length > 0;
    const certified = bill.state === 'CERTIFIED';
    const paid = payments.reduce((sum, payment) => (
      sum + decimalCents(payment.amount)
    ), 0n);
    let pending = null;
    let missing = [];
    const flags = [];

    if (certified) {
      if (!paymentsKnown) {
        hasUnknownPayments = true;
        missing = ['payments'];
      } else {
        pending = centsDecimal(decimalCents(bill.netAmountPassed) - paid);
        totalPending += decimalCents(pending);
        if (decimalCents(pending) < 0n) {
          flags.push('Overpaid, check data');
        }
      }
    } else {
      uncertifiedClaims.push({
        billId: bill.id,
        gross: bill.gross,
        state: bill.state,
      });
    }

    return {
      id: bill.id,
      billReference: bill.billReference ?? null,
      gross: bill.gross ?? null,
      state: bill.state ?? null,
      netAmountPassed: certified ? bill.netAmountPassed : null,
      certifiedDate: certified ? bill.certifiedDate ?? null : null,
      payments,
      paymentsKnown,
      desk: bill.desk ?? null,
      pending,
      missing,
      flags,
    };
  });

  return {
    bills: result,
    totalPending: hasUnknownPayments ? null : centsDecimal(totalPending),
    uncertifiedClaims,
  };
}

function briefPart(fields) {
  const missing = Object.entries(fields)
    .filter(([, value]) => value === null || value === undefined || value === '')
    .map(([name]) => name);
  return { fields, missing };
}

function buildBrief({ work, lastAcceptedReport, openIssues, waitingBills }) {
  return {
    promised: briefPart({
      grant: work.grant,
      sanctionedAmount: work.sanctionedAmount,
      agreementNumber: work.agreementNumber,
      agreementAmount: work.agreementAmount,
      contractor: work.contractor,
      originalTargetDate: work.originalTargetDate,
    }),
    delivered: briefPart({
      progressPercent: work.progressPercent,
      lastAcceptedReport: lastAcceptedReport?.id ?? null,
      handover: work.appStatus === 'Handed over' ? work.transferredOn : null,
    }),
    holdingUp: briefPart({
      openIssues,
      billsWaitingAtDesk: waitingBills,
      pendingReport: work.pendingReport?.id ?? null,
    }),
    responsible: briefPart({
      department: work.department,
      officers: work.officers,
      contractor: work.contractor,
    }),
  };
}

module.exports = {
  appStatus,
  buildBrief,
  centsDecimal,
  decimalCents,
  summarizeMoney,
};
