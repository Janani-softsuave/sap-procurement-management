const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { POST, PATCH } = server;
const { alice, bob, carol, admin, ids, base, action, requisition } = api;

const logSpy = jest.spyOn(console, 'log');

const PREFIX = '[audit-log] - ';

const entries = () => logSpy.mock.calls
    .filter(([message]) => typeof message === 'string' && message.startsWith(PREFIX))
    .map(([message, data]) => ({ event: message.slice(PREFIX.length).replace(/:$/, ''), data }));

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

const eventually = async (find) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
        const found = find(entries());
        if (found) return found;
        await pause(50);
    }
    return undefined;
};

const operationOf = (name, requisitionId) => (all) =>
    all.find((entry) => entry.event === 'SecurityEvent' && entry.data.data.action === name && entry.data.data.requisitionId === requisitionId);

const deniedOf = (name, requisitionId) => (all) =>
    all.find((entry) => entry.event === 'SecurityEvent' && entry.data.data.action === name && entry.data.data.requisitionId === requisitionId);

const changeOf = (type, id) => (all) =>
    all.filter((entry) => entry.event === 'ConfigurationModified' && entry.data.object.type === type && entry.data.object.id.ID === id);

describe('Audit logging of business operations', () => {
    beforeAll(async () => {
        await api.createDepartment('AU', { manager: 'bob' });
    });

    test('submitting, approving and ordering are logged with the acting user and the requisition values', async () => {
        const id = await api.createRequisition(alice, 'AU', [[ids.chair, 2], [ids.laptop, 1]]);

        await POST(action(id, 'submit'), {}, alice);
        const submitted = await eventually(operationOf('REQUISITION_SUBMIT', id));
        expect(submitted.data.user).toBe('alice');

        await POST(action(id, 'approve'), { comment: 'Fine' }, bob);
        const approved = await eventually(operationOf('REQUISITION_APPROVE', id));
        const stored = await requisition(id);
        expect(approved.data.user).toBe('bob');
        expect(approved.data.data).toMatchObject({
            requisition: stored.number,
            department: 'AU',
            amount: '2270.00',
            currency: 'INR',
            status: 'APPROVED'
        });

        await POST(action(id, 'createPurchaseOrders'), {}, carol);
        const ordered = await eventually(operationOf('PURCHASE_ORDERS_CREATE', id));
        expect(ordered.data.user).toBe('carol');
        expect(ordered.data.data.status).toBe('ORDERED');
    });

    test('rejecting and cancelling are logged', async () => {
        const rejected = await api.submitted(alice, 'AU', [[ids.chair, 1]]);
        await POST(action(rejected, 'rejectRequisition'), { comment: 'No budget' }, bob);
        expect((await eventually(operationOf('REQUISITION_REJECT', rejected))).data.user).toBe('bob');

        const cancelled = await api.approved(alice, 'AU', [[ids.chair, 1]]);
        await POST(action(cancelled, 'cancel'), { comment: 'Changed' }, alice);
        const entry = await eventually(operationOf('REQUISITION_CANCEL', cancelled));
        expect(entry.data.user).toBe('alice');
        expect(entry.data.data.status).toBe('CANCELLED');
    });

    test('an operation that is rolled back leaves no audit entry', async () => {
        await api.createDepartment('AT', { manager: 'bob', annualBudget: 500 });
        const first = await api.submitted(alice, 'AT', [[ids.chair, 1]]);
        const second = await api.submitted(alice, 'AT', [[ids.chair, 1]]);

        expect((await POST(action(first, 'approve'), {}, bob)).status).toBe(200);
        expect((await POST(action(second, 'approve'), {}, bob)).status).toBe(422);

        await eventually(operationOf('REQUISITION_APPROVE', first));
        await pause(500);
        expect(operationOf('REQUISITION_APPROVE', second)(entries())).toBeUndefined();
    });

    test('denied decisions are logged as security events with the reason', async () => {
        const own = await api.submitted(bob, 'AU', [[ids.chair, 1]]);
        await POST(action(own, 'approve'), {}, bob);
        const self = await eventually(deniedOf('REQUISITION_APPROVE_DENIED', own));
        expect(self.data.user).toBe('bob');
        expect(self.data.data.reason).toBe('SELF_APPROVAL');

        await api.createDepartment('AO', { manager: 'someone.else' });
        const foreign = await api.submitted(alice, 'AO', [[ids.chair, 1]]);
        await POST(action(foreign, 'rejectRequisition'), { comment: 'Not mine' }, bob);
        const other = await eventually(deniedOf('REQUISITION_REJECT_DENIED', foreign));
        expect(other.data.data.reason).toBe('NOT_DEPARTMENT_MANAGER');
    });

    test('a refused request for another reason is not logged as a denied decision', async () => {
        const id = await api.createRequisition(alice, 'AU', [[ids.chair, 1]]);
        expect((await POST(action(id, 'approve'), {}, bob)).status).toBe(409);

        await pause(500);
        expect(deniedOf('REQUISITION_APPROVE_DENIED', id)(entries())).toBeUndefined();
    });
});

describe('Audit logging of configuration changes', () => {
    test('a vendor status change records the old and the new value', async () => {
        const vendor = ids.northwind;
        expect((await PATCH(`${base}/Vendors(${vendor})`, { status_code: 'ONHOLD' }, carol)).status).toBe(200);

        const [change] = await eventually((all) => {
            const found = changeOf('procurement.Vendors', vendor)(all);
            return found.length > 0 ? found : undefined;
        });
        expect(change.data.user).toBe('carol');
        expect(change.data.attributes).toEqual([{ name: 'status_code', old: 'ACTIVE', new: 'ONHOLD' }]);

        await PATCH(`${base}/Vendors(${vendor})`, { status_code: 'ACTIVE' }, carol);
    });

    test('an update that changes nothing is not logged', async () => {
        const vendor = ids.contoso;
        await PATCH(`${base}/Vendors(${vendor})`, { status_code: 'ACTIVE' }, carol);
        await PATCH(`${base}/Vendors(${vendor})`, { phone: '+49 30 1234567' }, carol);

        await pause(500);
        expect(changeOf('procurement.Vendors', vendor)(entries())).toHaveLength(0);
    });

    test('price list and budget changes are logged', async () => {
        await PATCH(`${base}/CatalogItems(${ids.chair})`, { unitPrice: 425 }, carol);
        const price = await eventually((all) => {
            const found = changeOf('procurement.CatalogItems', ids.chair)(all);
            return found.length > 0 ? found[0] : undefined;
        });
        expect(price.data.attributes).toEqual([{ name: 'unitPrice', old: '410', new: '425' }]);
        await PATCH(`${base}/CatalogItems(${ids.chair})`, { unitPrice: 410 }, carol);

        await PATCH(`${base}/Departments('HR')`, { annualBudget: 75000, manager: 'dana' }, admin);
        const budget = await eventually((all) => {
            const found = changeOf('procurement.Departments', 'HR')(all);
            return found.length > 0 ? found[0] : undefined;
        });
        expect(budget.data.user).toBe('admin');
        expect(budget.data.attributes.map((attribute) => attribute.name).sort()).toEqual(['annualBudget', 'manager']);
        expect(budget.data.attributes.find((attribute) => attribute.name === 'manager')).toEqual({ name: 'manager', old: 'bob', new: 'dana' });
    });

    test('creating a vendor catalog item or department is logged', async () => {
        await api.createDepartment('NW', { manager: 'bob', annualBudget: 1000 });

        const created = await eventually((all) => {
            const found = changeOf('procurement.Departments', 'NW')(all);
            return found.length > 0 ? found[0] : undefined;
        });
        expect(created.data.attributes).toEqual(expect.arrayContaining([
            { name: 'manager', new: 'bob' },
            { name: 'annualBudget', new: '1000' },
            { name: 'currency_code', new: 'INR' }
        ]));
    });
});
