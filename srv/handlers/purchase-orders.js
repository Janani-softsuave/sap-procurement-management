const cds = require('@sap/cds');
const { Status, Action } = require('../lib/constants');
const { keyOf } = require('../lib/keys');
const { nextNumber } = require('../lib/numbering');
const { sumItems, toNumber } = require('../lib/totals');
const history = require('../lib/history');

module.exports = (srv) => {
    const { Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    srv.on('createPurchaseOrders', Requisitions, async (req) => {
        const requisition = await SELECT.one.from(db.Requisitions).where({ ID: keyOf(req) });
        if (!requisition) req.reject(404, 'REQUISITION_NOT_FOUND');
        if (requisition.status_code !== Status.APPROVED) {
            req.reject(409, 'INVALID_TRANSITION', [requisition.status_code]);
        }

        const items = await SELECT.from(db.RequisitionItems)
            .where({ requisition_ID: requisition.ID })
            .orderBy('position');

        if (items.some((item) => !item.vendor_ID)) req.reject(400, 'VENDOR_REQUIRED');

        const byVendor = items.reduce((groups, item) => {
            (groups[item.vendor_ID] = groups[item.vendor_ID] || []).push(item);
            return groups;
        }, {});

        const today = new Date().toISOString().slice(0, 10);

        for (const [vendorId, vendorItems] of Object.entries(byVendor)) {
            const number = await nextNumber(db.PurchaseOrders, 'PO');
            await INSERT.into(db.PurchaseOrders).entries({
                number,
                requisition_ID: requisition.ID,
                vendor_ID: vendorId,
                orderDate: today,
                currency_code: requisition.currency_code,
                totalAmount: sumItems(vendorItems),
                status_code: 'OPEN',
                items: vendorItems.map((item, index) => ({
                    position: (index + 1) * 10,
                    description: item.description,
                    quantity: toNumber(item.quantity),
                    unit: item.unit,
                    unitPrice: toNumber(item.unitPrice)
                }))
            });
        }

        await UPDATE(db.Requisitions).set({ status_code: Status.ORDERED }).where({ ID: requisition.ID });
        await history.record(requisition.ID, Action.ORDER, req.user.id, requisition.status_code, Status.ORDERED);

        return srv.read(Requisitions, requisition.ID);
    });
};
