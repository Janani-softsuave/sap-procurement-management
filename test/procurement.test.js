const cds = require('@sap/cds');

const { GET, POST, PATCH, axios } = cds.test(__dirname + '/..');

const base = '/odata/v4/procurement';
const alice = { auth: { username: 'alice', password: 'alice' } };
const bob = { auth: { username: 'bob', password: 'bob' } };
const carol = { auth: { username: 'carol', password: 'carol' } };

const ids = {
    laptop: '8b3e4c30-3d4f-4e5a-8c33-000000000001',
    chair: '8b3e4c30-3d4f-4e5a-8c33-000000000004',
    blockedVendor: '7f1c2a10-1b2d-4c3e-8a11-000000000004'
};

const futureDate = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

const draftPath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=false)`;
const activePath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=true)`;

const createDraft = async (user, department = 'IT') => {
    const { data } = await POST(`${base}/Requisitions`, { title: 'Team equipment', department_ID: department, neededBy: futureDate() }, user);
    return data.ID;
};

const addItem = async (user, requisitionId, catalogItem, quantity) => {
    const { data } = await POST(`${draftPath(requisitionId)}/items`, {}, user);
    await PATCH(`${draftPath(requisitionId)}/items(ID=${data.ID},IsActiveEntity=false)`, {
        catalogItem_ID: catalogItem,
        quantity
    }, user);
    return data.ID;
};

const activate = (user, id) => POST(`${draftPath(id)}/ProcurementService.draftActivate`, {}, user);

const createRequisition = async (user, department, lines) => {
    const id = await createDraft(user, department);
    for (const [catalogItem, quantity] of lines) await addItem(user, id, catalogItem, quantity);
    await activate(user, id);
    return id;
};

const expectError = async (promise, status, fragment) => {
    const response = await promise.then((r) => r, (e) => e.response);
    expect(response.status).toBe(status);
    if (fragment) expect(JSON.stringify(response.data)).toContain(fragment);
};

describe('Requisition lifecycle', () => {
    beforeAll(() => {
        axios.defaults.validateStatus = () => true;
    });

    test('draft totals are calculated and a number is assigned on activation', async () => {
        const id = await createDraft(alice);
        await addItem(alice, id, ids.laptop, 2);
        await addItem(alice, id, ids.chair, 1);

        const draft = await GET(draftPath(id), alice);
        expect(Number(draft.data.totalAmount)).toBe(3310);

        const activated = await activate(alice, id);
        expect(activated.status).toBe(201);

        const { data } = await GET(activePath(id), alice);
        expect(data.number).toMatch(/^PR-\d{6}$/);
        expect(data.status_code).toBe('NEW');
    });

    test('activation without items is rejected', async () => {
        const id = await createDraft(alice);
        const response = await activate(alice, id);
        expect(response.status).toBe(400);
    });

    test('full approval and purchase order flow', async () => {
        const id = await createRequisition(alice, 'IT', [[ids.laptop, 2], [ids.chair, 1]]);

        const submitted = await POST(`${activePath(id)}/ProcurementService.submit`, {}, alice);
        expect(submitted.status).toBe(200);
        expect(submitted.data.status_code).toBe('SUBMITTED');

        await expectError(POST(`${activePath(id)}/ProcurementService.approve`, {}, alice), 403);

        const approved = await POST(`${activePath(id)}/ProcurementService.approve`, { comment: 'Go ahead' }, bob);
        expect(approved.status).toBe(200);
        expect(approved.data.status_code).toBe('APPROVED');

        const department = await GET(`${base}/Departments('IT')`, bob);
        expect(Number(department.data.committedAmount)).toBe(3310);

        const ordered = await POST(`${activePath(id)}/ProcurementService.createPurchaseOrders`, {}, carol);
        expect(ordered.status).toBe(200);
        expect(ordered.data.status_code).toBe('ORDERED');

        const orders = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${id}&$expand=items`, carol);
        expect(orders.data.value).toHaveLength(2);

        const history = await GET(`${base}/ApprovalHistory?$filter=requisition_ID eq ${id}&$orderby=createdAt`, bob);
        expect(history.data.value.map((entry) => entry.action_code)).toEqual(['SUBMIT', 'APPROVE', 'ORDER']);
    });

    test('rejection requires a comment and returns the requisition to editing', async () => {
        const id = await createRequisition(alice, 'OPS', [[ids.chair, 1]]);
        await POST(`${activePath(id)}/ProcurementService.submit`, {}, alice);

        await expectError(POST(`${activePath(id)}/ProcurementService.rejectRequisition`, {}, bob), 400);

        const rejected = await POST(`${activePath(id)}/ProcurementService.rejectRequisition`, { comment: 'Not needed' }, bob);
        expect(rejected.data.status_code).toBe('REJECTED');

        const edit = await POST(`${activePath(id)}/ProcurementService.draftEdit`, { PreserveChanges: true }, alice);
        expect(edit.status).toBe(201);
    });

    test('a requisition above the remaining budget cannot be submitted', async () => {
        const id = await createRequisition(alice, 'HR', [[ids.laptop, 50]]);
        await expectError(POST(`${activePath(id)}/ProcurementService.submit`, {}, alice), 422, 'exceeds');
    });

    test('requesters only see their own requisitions', async () => {
        await createRequisition(bob, 'FIN', [[ids.chair, 1]]);
        const mine = await GET(`${base}/Requisitions`, alice);
        expect(mine.data.value.every((row) => row.createdBy === 'alice')).toBe(true);

        const all = await GET(`${base}/Requisitions`, bob);
        expect(all.data.value.some((row) => row.createdBy === 'bob')).toBe(true);
    });

    test('procurement users cannot create requisitions', async () => {
        const response = await POST(`${base}/Requisitions`, { title: 'Nope' }, carol);
        expect(response.status).toBe(403);
    });

    test('dashboard analytics are exposed', async () => {
        const kpis = await GET(`${base}/DashboardKPIs`, bob);
        expect(kpis.status).toBe(200);
        expect(kpis.data.value[0].total).toBeGreaterThan(0);

        const byStatus = await GET(`${base}/RequisitionsByStatus`, bob);
        expect(byStatus.data.value.length).toBeGreaterThan(0);

        const budgets = await GET(`${base}/DepartmentBudgets`, bob);
        expect(budgets.data.value).toHaveLength(4);
    });
});
