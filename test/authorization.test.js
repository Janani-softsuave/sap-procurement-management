const cds = require('@sap/cds');

const { GET, POST, PATCH, DELETE, axios } = cds.test(__dirname + '/..');

const base = '/odata/v4/procurement';
const alice = { auth: { username: 'alice', password: 'alice' } };
const bob = { auth: { username: 'bob', password: 'bob' } };
const carol = { auth: { username: 'carol', password: 'carol' } };
const admin = { auth: { username: 'admin', password: 'admin' } };

const ids = {
    laptop: '8b3e4c30-3d4f-4e5a-8c33-000000000001',
    chair: '8b3e4c30-3d4f-4e5a-8c33-000000000004'
};

const futureDate = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

const draftPath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=false)`;
const activePath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=true)`;
const action = (id, name) => `${activePath(id)}/ProcurementService.${name}`;

const createDraft = async (user, department) => {
    const { data } = await POST(`${base}/Requisitions`, { title: 'Regression', department_ID: department, neededBy: futureDate() }, user);
    return data.ID;
};

const addItem = async (user, requisitionId, catalogItem, quantity) => {
    const { data } = await POST(`${draftPath(requisitionId)}/items`, {}, user);
    await PATCH(`${draftPath(requisitionId)}/items(ID=${data.ID},IsActiveEntity=false)`, { catalogItem_ID: catalogItem, quantity }, user);
    return data.ID;
};

const createRequisition = async (user, department, lines) => {
    const id = await createDraft(user, department);
    for (const [catalogItem, quantity] of lines) await addItem(user, id, catalogItem, quantity);
    await POST(`${draftPath(id)}/ProcurementService.draftActivate`, {}, user);
    return id;
};

const submitted = async (user, department, lines) => {
    const id = await createRequisition(user, department, lines);
    await POST(action(id, 'submit'), {}, user);
    return id;
};

const approved = async (user, department, lines) => {
    const id = await submitted(user, department, lines);
    await POST(action(id, 'approve'), { comment: 'Approved' }, bob);
    return id;
};

const items = async (user, requisitionId) => {
    const { data } = await GET(`${base}/RequisitionItems?$filter=requisition_ID eq ${requisitionId}`, user);
    return data.value || [];
};

const committed = async (department) => {
    const { data } = await GET(`${base}/Departments('${department}')`, admin);
    return Number(data.committedAmount);
};

const totalOf = async (requisitionId) => {
    const { data } = await GET(`${activePath(requisitionId)}?$select=totalAmount`, admin);
    return Number(data.totalAmount);
};

const ownedBy = async (user) => {
    const { data } = await GET(`${base}/Requisitions?$select=ID`, user);
    return new Set(data.value.map((row) => row.ID));
};

const historyOf = async (user, requisitionId) => {
    const { data } = await GET(`${base}/ApprovalHistory?$filter=requisition_ID eq ${requisitionId}`, user);
    return data.value || [];
};

describe('Authorization and data protection', () => {
    beforeAll(() => {
        axios.defaults.validateStatus = () => true;
    });

    describe('requisition items', () => {
        test('active items cannot be deleted by their owner, a manager or an administrator', async () => {
            const id = await approved(alice, 'IT', [[ids.laptop, 1], [ids.chair, 1]]);
            const [item] = await items(alice, id);
            const target = `${base}/RequisitionItems(ID=${item.ID},IsActiveEntity=true)`;

            expect((await DELETE(target, alice)).status).toBe(409);
            expect((await DELETE(target, bob)).status).toBe(403);
            expect((await DELETE(target, carol)).status).toBe(403);
            expect((await DELETE(target, admin)).status).toBe(409);

            expect(await items(alice, id)).toHaveLength(2);
        });

        test('another requester cannot delete or read the items of a requisition', async () => {
            const id = await createRequisition(bob, 'FIN', [[ids.chair, 2]]);
            const [item] = await items(bob, id);
            const target = `${base}/RequisitionItems(ID=${item.ID},IsActiveEntity=true)`;

            expect((await DELETE(target, alice)).status).toBe(403);
            expect(await items(alice, id)).toHaveLength(0);
            expect(await items(bob, id)).toHaveLength(1);
            expect(await items(carol, id)).toHaveLength(1);
        });

        test('items can still be removed and replaced while editing a rejected requisition', async () => {
            const id = await submitted(alice, 'OPS', [[ids.laptop, 1], [ids.chair, 1]]);
            await POST(action(id, 'rejectRequisition'), { comment: 'Reduce the order' }, bob);

            const edit = await POST(action(id, 'draftEdit'), { PreserveChanges: true }, alice);
            expect(edit.status).toBe(201);

            const { data } = await GET(`${draftPath(id)}/items`, alice);
            const removed = await DELETE(`${draftPath(id)}/items(ID=${data.value[0].ID},IsActiveEntity=false)`, alice);
            expect(removed.status).toBe(204);

            const activated = await POST(`${draftPath(id)}/ProcurementService.draftActivate`, {}, alice);
            expect(activated.status).toBe(200);
            expect(await items(alice, id)).toHaveLength(1);
        });
    });

    describe('requisition deletion', () => {
        test('a requisition that was never submitted can be deleted by its owner', async () => {
            const id = await createRequisition(alice, 'HR', [[ids.chair, 1]]);

            expect((await DELETE(activePath(id), alice)).status).toBe(204);
            expect((await GET(activePath(id), admin)).status).toBe(404);
        });

        test('another requester cannot delete a requisition', async () => {
            const id = await createRequisition(bob, 'HR', [[ids.chair, 1]]);

            expect((await DELETE(activePath(id), alice)).status).toBe(403);
            expect((await GET(activePath(id), bob)).status).toBe(200);
        });

        test.each([
            ['submitted', (user) => submitted(user, 'HR', [[ids.chair, 1]])],
            ['approved', (user) => approved(user, 'HR', [[ids.chair, 1]])]
        ])('a requisition in status %s cannot be deleted and keeps its history', async (_, create) => {
            const id = await create(alice);
            const before = await historyOf(admin, id);

            expect((await DELETE(activePath(id), alice)).status).toBe(409);
            expect((await DELETE(activePath(id), admin)).status).toBe(409);

            expect((await GET(activePath(id), alice)).status).toBe(200);
            expect(await historyOf(admin, id)).toHaveLength(before.length);
            expect(await items(alice, id)).toHaveLength(1);
        });

        test('deleting an approved requisition is refused and the committed budget is unchanged', async () => {
            const id = await approved(alice, 'HR', [[ids.laptop, 2]]);
            const before = await committed('HR');

            expect((await DELETE(activePath(id), alice)).status).toBe(409);
            expect(await committed('HR')).toBe(before);

            const cancelled = await POST(action(id, 'cancel'), { comment: 'No longer needed' }, alice);
            expect(cancelled.status).toBe(200);
            expect(await committed('HR')).toBe(before - (await totalOf(id)));
        });

        test('a rejected requisition with recorded history cannot be deleted', async () => {
            const id = await submitted(alice, 'HR', [[ids.chair, 1]]);
            await POST(action(id, 'rejectRequisition'), { comment: 'Not now' }, bob);

            expect((await DELETE(activePath(id), alice)).status).toBe(409);
            expect(await historyOf(alice, id)).toHaveLength(2);
        });
    });

    describe('ownership based access', () => {
        let aliceRequisition;
        let bobRequisition;

        beforeAll(async () => {
            aliceRequisition = await approved(alice, 'OPS', [[ids.chair, 1]]);
            await POST(action(aliceRequisition, 'createPurchaseOrders'), {}, carol);
            bobRequisition = await approved(bob, 'FIN', [[ids.chair, 1]]);
            await POST(action(bobRequisition, 'createPurchaseOrders'), {}, carol);
        });

        test('a requester only sees the approval history of their own requisitions', async () => {
            expect((await historyOf(alice, aliceRequisition)).length).toBeGreaterThan(0);
            expect(await historyOf(alice, bobRequisition)).toHaveLength(0);

            const own = await ownedBy(alice);
            const { data } = await GET(`${base}/ApprovalHistory`, alice);
            expect(data.value.length).toBeGreaterThan(0);
            expect(data.value.every((entry) => own.has(entry.requisition_ID))).toBe(true);
        });

        test('a requester only sees purchase orders and their items for their own requisitions', async () => {
            const own = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${aliceRequisition}&$expand=items`, alice);
            expect(own.data.value.length).toBeGreaterThan(0);
            expect(own.data.value[0].items.length).toBeGreaterThan(0);

            const foreign = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${bobRequisition}`, alice);
            expect(foreign.data.value).toHaveLength(0);

            const ownIds = await ownedBy(alice);
            const all = await GET(`${base}/PurchaseOrders?$expand=items`, alice);
            expect(all.data.value.length).toBeGreaterThan(0);
            expect(all.data.value.every((order) => ownIds.has(order.requisition_ID))).toBe(true);

            const visible = new Set(all.data.value.flatMap((order) => order.items.map((line) => line.ID)));
            const lines = await GET(`${base}/PurchaseOrderItems`, alice);
            expect(lines.data.value.length).toBeGreaterThan(0);
            expect(lines.data.value.every((line) => visible.has(line.ID))).toBe(true);
        });

        test('managers, buyers and administrators keep read access to all documents', async () => {
            for (const user of [bob, carol, admin]) {
                expect((await historyOf(user, aliceRequisition)).length).toBeGreaterThan(0);
                const orders = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${aliceRequisition}`, user);
                expect(orders.data.value.length).toBeGreaterThan(0);
                expect(await items(user, aliceRequisition)).toHaveLength(1);
            }
        });

        test('the owner can read approvals, items and purchase orders through the requisition', async () => {
            const { status, data } = await GET(`${activePath(aliceRequisition)}?$expand=items,approvals,purchaseOrders`, alice);
            expect(status).toBe(200);
            expect(data.items.length).toBe(1);
            expect(data.approvals.length).toBeGreaterThan(0);
            expect(data.purchaseOrders.length).toBeGreaterThan(0);
        });

        test('history and purchase orders cannot be written through the service', async () => {
            expect((await POST(`${base}/ApprovalHistory`, { comment: 'forged' }, admin)).status).toBeGreaterThanOrEqual(400);
            expect((await POST(`${base}/PurchaseOrders`, { number: 'PO-FAKE' }, admin)).status).toBeGreaterThanOrEqual(400);
        });

        test('drafts of other requesters are not readable', async () => {
            const id = await createDraft(bob, 'FIN');
            const item = await addItem(bob, id, ids.chair, 1);

            expect((await GET(draftPath(id), alice)).status).not.toBe(200);
            const foreign = await GET(`${base}/RequisitionItems(ID=${item},IsActiveEntity=false)`, alice);
            expect(foreign.status).not.toBe(200);
        });
    });
});
