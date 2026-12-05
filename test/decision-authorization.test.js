const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { POST } = server;
const { alice, bob, admin, ids, action, history, requisition, failure } = api;

const decide = (id, user, name = 'approve', comment = 'Decision') => POST(action(id, name), { comment }, user);

const ledgerOf = (id) => cds.db.run(SELECT.from('procurement.BudgetCommitments').where({ requisition_ID: id }));

const expectUntouched = async (id) => {
    expect((await requisition(id)).status_code).toBe('SUBMITTED');
    expect((await history(id)).map((entry) => entry.action_code)).toEqual(['SUBMIT']);
    expect(await ledgerOf(id)).toHaveLength(0);
};

describe('Approval and rejection authorization', () => {
    beforeAll(async () => {
        await api.createDepartment('DX', { manager: 'erin' });
        await api.createDepartment('DN', { manager: undefined });
    });

    test('a manager of another department can neither approve nor reject', async () => {
        const id = await api.submitted(alice, 'DX', [[ids.chair, 1]]);

        const approval = await failure(decide(id, bob));
        expect(approval.status).toBe(403);
        expect(approval.body).toContain('NOT_DEPARTMENT_MANAGER');

        const rejection = await failure(decide(id, bob, 'rejectRequisition', 'Not for us'));
        expect(rejection.status).toBe(403);
        expect(rejection.body).toContain('NOT_DEPARTMENT_MANAGER');

        await expectUntouched(id);
    });

    test('the department manager can approve and reject', async () => {
        const toApprove = await api.submitted(alice, 'IT', [[ids.chair, 1]]);
        const toReject = await api.submitted(alice, 'IT', [[ids.chair, 1]]);

        expect((await decide(toApprove, bob)).status).toBe(200);
        expect((await decide(toReject, bob, 'rejectRequisition', 'Not needed')).status).toBe(200);

        expect((await requisition(toApprove)).status_code).toBe('APPROVED');
        expect((await requisition(toReject)).status_code).toBe('REJECTED');
    });

    test('without a department manager only an administrator can decide', async () => {
        const id = await api.submitted(alice, 'DN', [[ids.chair, 1]]);

        const approval = await failure(decide(id, bob));
        expect(approval.status).toBe(403);
        expect(approval.body).toContain('NO_DEPARTMENT_MANAGER');

        const rejection = await failure(decide(id, bob, 'rejectRequisition', 'No owner'));
        expect(rejection.status).toBe(403);
        expect(rejection.body).toContain('NO_DEPARTMENT_MANAGER');

        await expectUntouched(id);

        expect((await decide(id, admin)).status).toBe(200);
        expect((await requisition(id)).status_code).toBe('APPROVED');

        const other = await api.submitted(alice, 'DN', [[ids.chair, 1]]);
        expect((await decide(other, admin, 'rejectRequisition', 'Declined')).status).toBe(200);
        expect((await requisition(other)).status_code).toBe('REJECTED');
    });

    test('nobody decides on their own requisition, administrators included', async () => {
        const own = await api.submitted(bob, 'IT', [[ids.chair, 1]]);
        for (const response of [await failure(decide(own, bob)), await failure(decide(own, bob, 'rejectRequisition', 'Mine'))]) {
            expect(response.status).toBe(403);
            expect(response.body).toContain('SELF_APPROVAL');
        }

        const adminOwn = await api.submitted(admin, 'DN', [[ids.chair, 1]]);
        for (const response of [await failure(decide(adminOwn, admin)), await failure(decide(adminOwn, admin, 'rejectRequisition', 'Mine'))]) {
            expect(response.status).toBe(403);
            expect(response.body).toContain('SELF_APPROVAL');
        }

        expect((await requisition(own)).status_code).toBe('SUBMITTED');
        expect((await requisition(adminOwn)).status_code).toBe('SUBMITTED');
    });

    test('requesters cannot approve or reject', async () => {
        const id = await api.submitted(bob, 'IT', [[ids.chair, 1]]);

        expect((await failure(decide(id, alice))).status).toBe(403);
        expect((await failure(decide(id, alice, 'rejectRequisition', 'Nope'))).status).toBe(403);
        expect((await requisition(id)).status_code).toBe('SUBMITTED');
    });
});
