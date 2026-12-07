const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);
const { availability } = require('../srv/lib/availability');

const { GET } = server;
const { alice, bob, base } = api;
const carol = { auth: { username: 'carol', password: 'carol' } };
const admin = { auth: { username: 'admin', password: 'admin' } };

const user = (id, ...roles) => ({ id, is: (role) => roles.includes(role) });
const requisition = (status, createdBy = 'alice') => ({ createdBy, status_code: status, department_ID: 'IT' });
const department = { ID: 'IT', manager: 'bob' };

describe('Which actions a user may take', () => {
    test('a requester may submit and cancel only their own requisition', () => {
        expect(availability(user('alice', 'Requester'), requisition('NEW'), department)).toMatchObject({ maySubmit: true, mayCancel: true, canSubmit: true, canCancel: true });
        expect(availability(user('dave', 'Requester'), requisition('NEW'), department)).toMatchObject({ maySubmit: false, mayCancel: false, canSubmit: false, canCancel: false });
    });

    test('only the manager of the department may decide, and never on their own requisition', () => {
        const submitted = requisition('SUBMITTED');

        expect(availability(user('bob', 'Requester', 'Manager'), submitted, department)).toMatchObject({ mayApprove: true, canApprove: true });
        expect(availability(user('erin', 'Requester', 'Manager'), submitted, department)).toMatchObject({ mayApprove: false, canApprove: false });
        expect(availability(user('alice', 'Requester'), submitted, department)).toMatchObject({ mayApprove: false });
        expect(availability(user('bob', 'Requester', 'Manager'), requisition('SUBMITTED', 'bob'), department)).toMatchObject({ mayApprove: false });
        expect(availability(user('bob', 'Manager'), submitted, { ID: 'IT', manager: null })).toMatchObject({ mayApprove: false });
    });

    test('only procurement may create purchase orders, and only for approved requisitions', () => {
        expect(availability(user('carol', 'Procurement'), requisition('APPROVED'), department)).toMatchObject({ mayOrder: true, canOrder: true });
        expect(availability(user('carol', 'Procurement'), requisition('SUBMITTED'), department)).toMatchObject({ mayOrder: true, canOrder: false });
        expect(availability(user('alice', 'Requester'), requisition('APPROVED'), department)).toMatchObject({ mayOrder: false, canOrder: false });
    });

    test('the status still limits what is possible', () => {
        const owner = user('alice', 'Requester');

        expect(availability(owner, requisition('SUBMITTED'), department).canSubmit).toBe(false);
        expect(availability(owner, requisition('ORDERED'), department).canCancel).toBe(false);
        expect(availability(owner, requisition('APPROVED'), department).canCancel).toBe(true);
    });

    test('an administrator may use every action but still not approve their own requisition', () => {
        const root = user('admin', 'Admin');

        expect(availability(root, requisition('SUBMITTED'), department)).toMatchObject({ maySubmit: true, mayApprove: true, mayOrder: true, mayCancel: true });
        expect(availability(root, requisition('SUBMITTED', 'admin'), department).mayApprove).toBe(false);
    });
});

describe('What the service tells each user about a pending requisition', () => {
    const fields = 'maySubmit,mayApprove,mayOrder,mayCancel,canApprove,canOrder';
    const read = async (login) => (await GET(`${base}/Requisitions?$filter=number%20eq%20'PR-000001'&$select=number,${fields}`, login)).data.value[0];

    test('alice, who raised it, sees no approval or ordering actions', async () => {
        expect(await read(alice)).toMatchObject({ maySubmit: true, mayCancel: true, mayApprove: false, mayOrder: false, canApprove: false });
    });

    test('bob, the manager of its department, may approve it', async () => {
        expect(await read(bob)).toMatchObject({ mayApprove: true, canApprove: true, maySubmit: false, mayCancel: false, mayOrder: false });
    });

    test('carol, the buyer, can neither approve nor submit it', async () => {
        expect(await read(carol)).toMatchObject({ mayApprove: false, maySubmit: false, mayCancel: false, mayOrder: true, canOrder: false });
    });

    test('the administrator may use every action', async () => {
        expect(await read(admin)).toMatchObject({ mayApprove: true, maySubmit: true, mayOrder: true, mayCancel: true });
    });

    test('the buttons disappear for users who may not use them', () => {
        const annotations = fs.readFileSync(path.join(__dirname, '..', 'app', 'requisitions', 'annotations.cds'), 'utf8');

        for (const [action, field] of [['submit', 'maySubmit'], ['approve', 'mayApprove'], ['rejectRequisition', 'mayApprove'], ['createPurchaseOrders', 'mayOrder'], ['cancel', 'mayCancel']]) {
            expect(annotations).toContain(`Action : 'ProcurementService.${action}', ![@UI.Hidden] : (not ${field})`);
        }
    });
});
