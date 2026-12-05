const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET, POST, PATCH } = server;
const { alice, carol, ids, base, action, history, requisition, failure } = api;

const rangeOf = (series) => cds.db.run(SELECT.one.from('procurement.NumberRanges').where({ series }));
const ordersOf = async (id) => (await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${id}`, carol)).data.value;
const setVendorStatus = (id, code) => PATCH(`${base}/Vendors(${id})`, { status_code: code }, carol);

let sequence = 0;

const createVendorItem = async () => {
    sequence += 1;
    const vendor = await POST(`${base}/Vendors`, { vendorNumber: `V90${sequence}`, name: `Late Block ${sequence} GmbH` }, carol);
    const item = await POST(`${base}/CatalogItems`, {
        itemNumber: `LB-${sequence}`,
        description: `Late block item ${sequence}`,
        category_code: 'IT',
        unit: 'EA',
        unitPrice: 100,
        currency_code: 'INR',
        vendor_ID: vendor.data.ID
    }, carol);
    return { vendorId: vendor.data.ID, vendorName: vendor.data.name, itemId: item.data.ID };
};

describe('Vendor status at purchase order creation', () => {
    beforeAll(async () => {
        await api.createDepartment('VS', { manager: 'bob' });
    });

    test('a vendor blocked after approval prevents the order', async () => {
        const { vendorId, vendorName, itemId } = await createVendorItem();
        const id = await api.approved(alice, 'VS', [[itemId, 2]]);
        const before = (await rangeOf('PO')).current;

        expect((await setVendorStatus(vendorId, 'BLOCKED')).status).toBe(200);

        const refused = await failure(POST(action(id, 'createPurchaseOrders'), {}, carol));
        expect(refused.status).toBe(422);
        expect(refused.body).toContain('VENDOR_BLOCKED');
        expect(refused.body).toContain(vendorName);

        expect((await requisition(id)).status_code).toBe('APPROVED');
        expect(await ordersOf(id)).toHaveLength(0);
        expect((await history(id)).map((entry) => entry.action_code)).toEqual(['SUBMIT', 'APPROVE']);
        expect((await rangeOf('PO')).current).toBe(before);
    });

    test('one blocked vendor stops the whole order and nothing is partially created', async () => {
        const { vendorId, itemId } = await createVendorItem();
        const id = await api.approved(alice, 'VS', [[itemId, 1], [ids.laptop, 1]]);

        await setVendorStatus(vendorId, 'BLOCKED');

        expect((await POST(action(id, 'createPurchaseOrders'), {}, carol)).status).toBe(422);
        expect(await ordersOf(id)).toHaveLength(0);
        expect((await requisition(id)).status_code).toBe('APPROVED');
    });

    test('the order succeeds once the vendor is released again', async () => {
        const { vendorId, itemId } = await createVendorItem();
        const id = await api.approved(alice, 'VS', [[itemId, 1]]);

        await setVendorStatus(vendorId, 'BLOCKED');
        expect((await POST(action(id, 'createPurchaseOrders'), {}, carol)).status).toBe(422);

        await setVendorStatus(vendorId, 'ACTIVE');
        expect((await POST(action(id, 'createPurchaseOrders'), {}, carol)).status).toBe(200);

        const orders = await ordersOf(id);
        expect(orders).toHaveLength(1);
        expect(orders[0].vendor_ID).toBe(vendorId);
        expect((await requisition(id)).status_code).toBe('ORDERED');
    });

    test('a blocked vendor is still refused when the requisition is saved', async () => {
        const { vendorId, itemId } = await createVendorItem();
        const draft = await api.prepareDraft(alice, 'VS', [[itemId, 1]]);
        await setVendorStatus(vendorId, 'BLOCKED');

        const refused = await failure(api.activate(alice, draft));
        expect(refused.status).toBe(400);
        expect(refused.body).toContain('VENDOR_BLOCKED');
    });
});
