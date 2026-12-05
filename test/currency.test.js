const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET, POST, PATCH } = server;
const { alice, bob, carol, admin, ids, base, action, draftPath, requisition, failure } = api;

const ledgerOf = (id) => cds.db.run(SELECT.from('procurement.BudgetCommitments').where({ requisition_ID: id }));
const departmentOf = (id) => cds.db.run(SELECT.one.from('procurement.Departments').where({ ID: id }));

let catalogCounter = 0;

const createCatalogItem = async (currency, unitPrice) => {
    const response = await POST(`${base}/CatalogItems`, {
        itemNumber: `${currency}-${++catalogCounter}`,
        description: `Catalog item in ${currency}`,
        category_code: 'IT',
        unit: 'EA',
        unitPrice,
        currency_code: currency,
        vendor_ID: ids.northwind
    }, carol);
    if (response.status !== 201) throw new Error(`Catalog item was not created: ${response.status}`);
    return response.data.ID;
};

const totalOf = async (user, id, path = draftPath) => Number((await GET(path(id), user)).data.totalAmount);

describe('Currency consistency', () => {
    beforeAll(async () => {
        await api.createDepartment('CE', { manager: 'bob', currency: 'INR' });
        await api.createDepartment('CU', { manager: 'bob', currency: 'USD' });
    });

    test('a draft takes the currency of its department', async () => {
        const created = await api.createDraft(alice, 'CU');
        expect((await GET(draftPath(created), alice)).data.currency_code).toBe('USD');

        await PATCH(draftPath(created), { department_ID: 'CE' }, alice);
        expect((await GET(draftPath(created), alice)).data.currency_code).toBe('INR');
    });

    test('a catalog price in another currency blocks the activation', async () => {
        const dollar = await createCatalogItem('USD', 100);
        const id = await api.prepareDraft(alice, 'CE', [[dollar, 1]]);

        const refused = await failure(api.activate(alice, id));
        expect(refused.status).toBe(400);
        expect(refused.body).toContain('CURRENCY_MISMATCH');
        expect(refused.body).toContain('catalog price is in USD');

        expect((await GET(`${base}/Requisitions(ID=${id},IsActiveEntity=true)`, admin)).status).toBe(404);
    });

    test('changing the department to another currency blocks the activation', async () => {
        const id = await api.prepareDraft(alice, 'CE', [[ids.chair, 1]]);
        await PATCH(draftPath(id), { department_ID: 'CU' }, alice);

        const refused = await failure(api.activate(alice, id));
        expect(refused.status).toBe(400);
        expect(refused.body).toContain('CURRENCY_MISMATCH');
    });

    test('a requisition, its commitment and its orders keep one currency', async () => {
        const dollar = await createCatalogItem('USD', 250);
        const id = await api.approved(alice, 'CU', [[dollar, 4]]);
        expect((await requisition(id)).currency_code).toBe('USD');

        await POST(action(id, 'createPurchaseOrders'), {}, carol);

        const orders = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${id}`, carol);
        expect(orders.data.value).toHaveLength(1);
        expect(orders.data.value[0].currency_code).toBe('USD');
        expect(Number(orders.data.value[0].totalAmount)).toBe(1000);

        const [commitment] = await ledgerOf(id);
        expect(commitment.currency_code).toBe('USD');
    });

    test('approval is refused when the budget currency changed after submission', async () => {
        const id = await api.submitted(alice, 'CE', [[ids.chair, 1]]);
        await PATCH(`${base}/Departments('CE')`, { currency_code: 'USD' }, admin);

        const refused = await failure(POST(action(id, 'approve'), {}, bob));
        expect(refused.status).toBe(422);
        expect(refused.body).toContain('DEPARTMENT_CURRENCY_MISMATCH');

        expect((await requisition(id)).status_code).toBe('SUBMITTED');
        expect(await ledgerOf(id)).toHaveLength(0);
        expect(Number((await departmentOf('CE')).committedAmount)).toBe(0);

        await PATCH(`${base}/Departments('CE')`, { currency_code: 'INR' }, admin);
    });
});

describe('Decimal precision', () => {
    beforeAll(async () => {
        await api.createDepartment('DP', { manager: 'bob', annualBudget: 100.1 });
    });

    test('item totals are rounded per line without floating point drift', async () => {
        const id = await api.createDraft(alice, 'DP');
        await api.addManualItem(alice, id, 1.005, 1);
        expect(await totalOf(alice, id)).toBe(1.01);

        await api.addManualItem(alice, id, 0.145, 1);
        expect(await totalOf(alice, id)).toBe(1.16);

        expect((await api.activate(alice, id)).status).toBe(201);
        expect(await totalOf(alice, id, api.activePath)).toBe(1.16);
    });

    test('the budget is checked against exact decimals', async () => {
        const exact = await api.createDraft(alice, 'DP');
        await api.addManualItem(alice, exact, 1, 100.1);
        await api.activate(alice, exact);

        expect((await POST(action(exact, 'submit'), {}, alice)).status).toBe(200);
        expect((await POST(action(exact, 'approve'), {}, bob)).status).toBe(200);
        expect(Number((await departmentOf('DP')).committedAmount)).toBe(100.1);
        expect(Number((await departmentOf('DP')).availableBudget)).toBe(0);

        const extra = await api.createDraft(alice, 'DP');
        await api.addManualItem(alice, extra, 1, 0.01);
        await api.activate(alice, extra);

        const refused = await failure(POST(action(extra, 'submit'), {}, alice));
        expect(refused.status).toBe(422);
        expect(refused.body).toContain('BUDGET_EXCEEDED');
        expect(refused.body).toContain('0.00');
    });
});
