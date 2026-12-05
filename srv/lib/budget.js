const cds = require('@sap/cds');
const { toNumber } = require('./totals');

const available = async (departmentId) => {
    const { Departments } = cds.entities('procurement');
    const department = await SELECT.one.from(Departments).where({ ID: departmentId });
    if (!department) return null;
    return {
        department,
        remaining: toNumber(department.annualBudget) - toNumber(department.committedAmount)
    };
};

const commit = async (departmentId, amount) => {
    const { Departments } = cds.entities('procurement');
    await UPDATE(Departments).set({ committedAmount: { '+=': amount } }).where({ ID: departmentId });
};

const release = async (departmentId, amount) => {
    const { Departments } = cds.entities('procurement');
    await UPDATE(Departments).set({ committedAmount: { '-=': amount } }).where({ ID: departmentId });
};

module.exports = { available, commit, release };
