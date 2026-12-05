const cds = require('@sap/cds');
const { Commitment } = require('./constants');
const money = require('./money');

const available = async (departmentId) => {
    const { Departments } = cds.entities('procurement');
    const department = await SELECT.one.from(Departments).where({ ID: departmentId });
    if (!department) return null;
    return {
        department,
        remaining: money.subtract(department.annualBudget, department.committedAmount)
    };
};

const commit = async (requisition) => {
    const { Departments, BudgetCommitments } = cds.entities('procurement');
    const amount = money.toNumber(requisition.totalAmount);

    const reserved = await UPDATE(Departments)
        .set({ committedAmount: { '+=': amount } })
        .where('ID =', requisition.department_ID, 'and annualBudget - committedAmount >=', amount);
    if (!reserved) return false;

    await INSERT.into(BudgetCommitments).entries({
        requisition_ID: requisition.ID,
        department_ID: requisition.department_ID,
        amount: money.format(requisition.totalAmount),
        currency_code: requisition.currency_code,
        status: Commitment.COMMITTED
    });
    return true;
};

const release = async (requisitionId) => {
    const { Departments, BudgetCommitments } = cds.entities('procurement');
    const commitment = await SELECT.one.from(BudgetCommitments).where({
        requisition_ID: requisitionId,
        status: Commitment.COMMITTED
    });
    if (!commitment) return false;

    const released = await UPDATE(BudgetCommitments)
        .set({ status: Commitment.RELEASED, releasedAt: new Date().toISOString() })
        .where({ ID: commitment.ID, status: Commitment.COMMITTED });
    if (!released) return false;

    await UPDATE(Departments)
        .set({ committedAmount: { '-=': money.toNumber(commitment.amount) } })
        .where({ ID: commitment.department_ID });
    return true;
};

module.exports = { available, commit, release };
