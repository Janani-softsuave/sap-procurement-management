const cds = require('@sap/cds');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET, POST } = server;
const { alice, carol, ids, base, action, requisition } = api;

const rangeOf = (series) => cds.db.run(SELECT.one.from('procurement.NumberRanges').where({ series }));
const numberOf = async (id) => (await requisition(id)).number;
const orderNumbers = async (id) => {
    const { data } = await GET(`${base}/PurchaseOrders?$filter=requisition_ID eq ${id}&$orderby=number`, carol);
    return data.value.map((order) => order.number);
};
const sequence = (number) => parseInt(number.slice(3), 10);

describe('Document numbering', () => {
    beforeAll(async () => {
        await api.createDepartment('NB', { manager: 'bob' });
    });

    test('simultaneous activations receive distinct consecutive numbers', async () => {
        const drafts = [];
        for (let index = 0; index < 5; index += 1) drafts.push(await api.prepareDraft(alice, 'NB', [[ids.chair, 1]]));

        const responses = await Promise.all(drafts.map((id) => api.activate(alice, id)));
        expect(responses.map((response) => response.status)).toEqual([201, 201, 201, 201, 201]);

        const numbers = (await Promise.all(drafts.map(numberOf))).map(sequence).sort((a, b) => a - b);
        expect(new Set(numbers).size).toBe(5);
        expect(numbers[4] - numbers[0]).toBe(4);
        expect(numbers[0]).toBeGreaterThan(5);
        expect((await rangeOf('PR')).current).toBe(numbers[4]);
    });

    test('purchase orders of one requisition receive distinct numbers', async () => {
        const id = await api.approved(alice, 'NB', [[ids.laptop, 1], [ids.chair, 1]]);
        await POST(action(id, 'createPurchaseOrders'), {}, carol);

        const numbers = await orderNumbers(id);
        expect(numbers).toHaveLength(2);
        expect(new Set(numbers).size).toBe(2);
        numbers.forEach((number) => expect(number).toMatch(/^PO-\d{6}$/));
        expect(sequence(numbers[0])).toBeGreaterThan(1);
        expect((await rangeOf('PO')).current).toBe(sequence(numbers[1]));
    });

    test('a missing number range is rebuilt from the highest number in use', async () => {
        const [highest] = (await cds.db.run(SELECT.from('procurement.PurchaseOrders').columns('number')))
            .map((order) => sequence(order.number))
            .sort((a, b) => b - a);
        await cds.db.run(DELETE.from('procurement.NumberRanges').where({ series: 'PO' }));

        const id = await api.approved(alice, 'NB', [[ids.chair, 1]]);
        await POST(action(id, 'createPurchaseOrders'), {}, carol);

        expect((await orderNumbers(id))).toEqual([`PO-${String(highest + 1).padStart(6, '0')}`]);
        expect((await rangeOf('PO')).current).toBe(highest + 1);
    });

    test('numbers are not consumed by drafts that are never activated', async () => {
        const before = (await rangeOf('PR')).current;
        await api.prepareDraft(alice, 'NB', [[ids.chair, 1]]);

        expect((await rangeOf('PR')).current).toBe(before);
    });
});

describe('Database uniqueness', () => {
    let existing;
    let order;

    beforeAll(async () => {
        const id = await api.approved(alice, 'NB', [[ids.laptop, 1]]);
        await POST(action(id, 'createPurchaseOrders'), {}, carol);
        [existing] = await cds.db.run(SELECT.from('procurement.Requisitions').where({ ID: id }));
        [order] = await cds.db.run(SELECT.from('procurement.PurchaseOrders').where({ requisition_ID: id }));
    });

    const rows = (entity, where) => cds.db.run(SELECT.from(entity).where(where));

    test('a requisition number cannot be used twice', async () => {
        const attempt = cds.db.run(INSERT.into('procurement.Requisitions').entries({ title: 'Duplicate', number: existing.number }));

        expect(await api.refused(attempt)).toBe(true);
        expect(await rows('procurement.Requisitions', { number: existing.number })).toHaveLength(1);
    });

    test('a purchase order number cannot be used twice', async () => {
        const attempt = cds.db.run(INSERT.into('procurement.PurchaseOrders').entries({
            number: order.number,
            requisition_ID: existing.ID,
            vendor_ID: ids.contoso
        }));

        expect(await api.refused(attempt)).toBe(true);
        expect(await rows('procurement.PurchaseOrders', { number: order.number })).toHaveLength(1);
    });

    test('a requisition cannot receive a second order for the same vendor', async () => {
        const attempt = cds.db.run(INSERT.into('procurement.PurchaseOrders').entries({
            number: 'PO-999999',
            requisition_ID: order.requisition_ID,
            vendor_ID: order.vendor_ID
        }));

        expect(await api.refused(attempt)).toBe(true);
        expect(await rows('procurement.PurchaseOrders', { requisition_ID: order.requisition_ID })).toHaveLength(1);
        expect(await rows('procurement.PurchaseOrders', { number: 'PO-999999' })).toHaveLength(0);
    });
});
