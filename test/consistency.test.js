const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET, POST, PATCH } = server;
const { alice, bob, admin, ids, base, action, history, requisition, failure } = api;

const money = require('../srv/lib/money');
const status = require('../srv/lib/status');
const budget = require('../srv/lib/budget');

const ledgerOf = (id) => cds.db.run(SELECT.from('procurement.BudgetCommitments').where({ requisition_ID: id }));
const departmentOf = (id) => cds.db.run(SELECT.one.from('procurement.Departments').where({ ID: id }));
const count = (rows, code) => rows.filter((entry) => entry.action_code === code).length;
const statuses = (responses) => responses.map((response) => response.status).sort();

describe('Concurrency guards', () => {
    beforeAll(async () => {
        await api.createDepartment('CN', { manager: 'bob' });
    });

    test('simultaneous approvals commit the budget exactly once', async () => {
        const id = await api.submitted(alice, 'CN', [[ids.chair, 2]]);

        const responses = await Promise.all([1, 2, 3].map(() => POST(action(id, 'approve'), { comment: 'Go' }, bob)));

        expect(statuses(responses)).toEqual([200, 409, 409]);
        expect((await requisition(id)).status_code).toBe('APPROVED');
        expect(Number((await departmentOf('CN')).committedAmount)).toBe(820);
        expect(await ledgerOf(id)).toHaveLength(1);
        expect(count(await history(id), 'APPROVE')).toBe(1);
    });

    test('simultaneous purchase order requests create each order once', async () => {
        const id = await api.approved(alice, 'CN', [[ids.laptop, 1], [ids.chair, 1]]);

        const responses = await Promise.all([1, 2].map(() => POST(action(id, 'createPurchaseOrders'), {}, api.carol)));

        expect(statuses(responses)).toEqual([200, 409]);
        const orders = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${id}`, api.carol);
        expect(orders.data.value).toHaveLength(2);
        expect(count(await history(id), 'ORDER')).toBe(1);
    });

    test('a transition based on a stale status is refused', async () => {
        const id = await api.createRequisition(alice, 'CN', [[ids.chair, 1]]);

        expect(await status.move(id, 'SUBMITTED', 'APPROVED')).toBe(false);
        expect((await requisition(id)).status_code).toBe('NEW');

        expect(await status.move(id, 'NEW', 'SUBMITTED')).toBe(true);
        expect(await status.move(id, 'NEW', 'SUBMITTED')).toBe(false);
        expect((await requisition(id)).status_code).toBe('SUBMITTED');
    });

    test('an approval that no longer fits the budget is refused although the earlier check passed', async () => {
        await api.createDepartment('TB', { manager: 'bob', annualBudget: 1000 });
        const first = await api.submitted(alice, 'TB', [[ids.chair, 2]]);
        const second = await api.submitted(alice, 'TB', [[ids.chair, 2]]);

        expect((await POST(action(first, 'approve'), {}, bob)).status).toBe(200);

        const stale = await cds.db.run(SELECT.one.from('procurement.Requisitions').where({ ID: second }));
        expect(await budget.commit(stale)).toBe(false);

        const refused = await failure(POST(action(second, 'approve'), {}, bob));
        expect(refused.status).toBe(422);
        expect(refused.body).toContain('BUDGET_EXCEEDED');

        expect((await requisition(second)).status_code).toBe('SUBMITTED');
        expect(Number((await departmentOf('TB')).committedAmount)).toBe(820);
        expect(await ledgerOf(second)).toHaveLength(0);
        expect(count(await history(second), 'APPROVE')).toBe(0);
    });
});

describe('Budget commitment ledger', () => {
    beforeAll(async () => {
        await api.createDepartment('LG', { manager: 'bob' });
    });

    test('approval records a commitment for the department', async () => {
        const id = await api.approved(alice, 'LG', [[ids.laptop, 1], [ids.chair, 1]]);

        const [commitment] = await ledgerOf(id);
        expect(commitment.department_ID).toBe('LG');
        expect(commitment.currency_code).toBe('INR');
        expect(commitment.status).toBe('COMMITTED');
        expect(money.format(commitment.amount)).toBe('1860.00');
        expect(Number((await departmentOf('LG')).committedAmount)).toBe(1860);
    });

    test('submitting or rejecting does not commit budget', async () => {
        const submitted = await api.submitted(alice, 'LG', [[ids.chair, 1]]);
        const rejected = await api.submitted(alice, 'LG', [[ids.chair, 1]]);
        await POST(action(rejected, 'rejectRequisition'), { comment: 'No' }, bob);

        expect(await ledgerOf(submitted)).toHaveLength(0);
        expect(await ledgerOf(rejected)).toHaveLength(0);
    });

    test('cancelling an approved requisition releases its commitment', async () => {
        const before = Number((await departmentOf('LG')).committedAmount);
        const id = await api.approved(alice, 'LG', [[ids.desk, 2]]);
        expect(Number((await departmentOf('LG')).committedAmount)).toBe(before + 1280);

        expect((await POST(action(id, 'cancel'), { comment: 'Changed plans' }, alice)).status).toBe(200);

        const [commitment] = await ledgerOf(id);
        expect(commitment.status).toBe('RELEASED');
        expect(commitment.releasedAt).toBeTruthy();
        expect(Number((await departmentOf('LG')).committedAmount)).toBe(before);
    });

    test('cancelling before approval leaves the ledger untouched', async () => {
        const before = Number((await departmentOf('LG')).committedAmount);
        const id = await api.submitted(alice, 'LG', [[ids.chair, 1]]);

        expect((await POST(action(id, 'cancel'), {}, alice)).status).toBe(200);
        expect(await ledgerOf(id)).toHaveLength(0);
        expect(Number((await departmentOf('LG')).committedAmount)).toBe(before);
    });

    test('a cancellation without an active commitment is refused and rolled back', async () => {
        const before = Number((await departmentOf('LG')).committedAmount);
        const id = await api.approved(alice, 'LG', [[ids.chair, 1]]);
        const [commitment] = await ledgerOf(id);
        await cds.db.run(DELETE.from('procurement.BudgetCommitments').where({ ID: commitment.ID }));

        const refused = await failure(POST(action(id, 'cancel'), {}, alice));
        expect(refused.status).toBe(409);
        expect(refused.body).toContain('BUDGET_COMMITMENT_MISSING');

        expect((await requisition(id)).status_code).toBe('APPROVED');
        expect(count(await history(id), 'CANCEL')).toBe(0);
        expect(Number((await departmentOf('LG')).committedAmount)).toBe(before + 410);

        await cds.db.run(INSERT.into('procurement.BudgetCommitments').entries(commitment));
    });

    test('a requisition can only be committed once', async () => {
        const id = await api.approved(alice, 'LG', [[ids.chair, 1]]);
        const [commitment] = await ledgerOf(id);

        const attempt = cds.db.run(INSERT.into('procurement.BudgetCommitments').entries({
            requisition_ID: id,
            department_ID: 'LG',
            amount: commitment.amount,
            currency_code: 'INR',
            status: 'COMMITTED'
        }));

        expect(await api.refused(attempt)).toBe(true);
        expect(await ledgerOf(id)).toHaveLength(1);
    });

    test('the committed amount of a department cannot be edited through the service', async () => {
        const before = Number((await departmentOf('IT')).committedAmount);

        await PATCH(`${base}/Departments('IT')`, { committedAmount: 1 }, admin);

        expect(Number((await departmentOf('IT')).committedAmount)).toBe(before);
    });

    test('every department counter equals the sum of its open commitments', async () => {
        const departments = await cds.db.run(SELECT.from('procurement.Departments'));
        const commitments = await cds.db.run(SELECT.from('procurement.BudgetCommitments').where({ status: 'COMMITTED' }));

        expect(departments.length).toBeGreaterThan(4);
        for (const department of departments) {
            const open = commitments
                .filter((commitment) => commitment.department_ID === department.ID)
                .reduce((sum, commitment) => sum + money.toCents(commitment.amount), 0n);
            expect([department.ID, money.fromCents(money.toCents(department.committedAmount))])
                .toEqual([department.ID, money.fromCents(open)]);
        }
    });
});
