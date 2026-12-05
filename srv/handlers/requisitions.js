const cds = require('@sap/cds');
const { Status, VendorStatus, EDITABLE_STATUSES } = require('../lib/constants');
const { nextNumber } = require('../lib/numbering');
const { sumItems, toNumber } = require('../lib/totals');
const { keyOf } = require('../lib/keys');

module.exports = (srv) => {
    const { Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    srv.before('NEW', Requisitions.drafts, (req) => {
        req.data.requester = req.user.id;
        req.data.status_code = Status.NEW;
        req.data.currency_code = req.data.currency_code || 'EUR';
    });

    srv.before('EDIT', Requisitions, async (req) => {
        const requisition = await SELECT.one.from(db.Requisitions).columns('status_code').where({ ID: keyOf(req) });
        if (requisition && !EDITABLE_STATUSES.includes(requisition.status_code)) {
            req.reject(409, 'REQUISITION_NOT_EDITABLE', [requisition.status_code]);
        }
    });

    srv.before('PATCH', Requisitions.drafts, async (req) => {
        if (!req.data.department_ID) return;
        const department = await SELECT.one.from(db.Departments).columns('currency_code').where({ ID: req.data.department_ID });
        if (department) req.data.currency_code = department.currency_code;
    });

    srv.before(['CREATE', 'UPDATE'], Requisitions, async (req) => {
        const data = req.data;
        const existing = data.ID
            ? await SELECT.one.from(db.Requisitions).columns('status_code', 'number').where({ ID: data.ID })
            : null;

        const items = data.items
            ? data.items
            : data.ID
                ? await SELECT.from(db.RequisitionItems).where({ requisition_ID: data.ID })
                : [];

        if (items.length === 0) {
            req.error(400, 'NO_ITEMS', 'items');
        }

        if (data.neededBy && data.neededBy < new Date().toISOString().slice(0, 10)) {
            req.error(400, 'NEEDED_BY_PAST', 'neededBy');
        }

        const vendorIds = [...new Set(items.map((item) => item.vendor_ID).filter(Boolean))];
        if (vendorIds.length > 0) {
            const blocked = await SELECT.from(db.Vendors)
                .columns('name')
                .where({ ID: { in: vendorIds }, status_code: VendorStatus.BLOCKED });
            blocked.forEach((vendor) => req.error(400, 'VENDOR_BLOCKED', 'items', [vendor.name]));
        }

        items.forEach((item, index) => {
            if (toNumber(item.quantity) <= 0) req.error(400, 'QUANTITY_POSITIVE', 'items', [index + 1]);
            if (toNumber(item.unitPrice) < 0) req.error(400, 'PRICE_NEGATIVE', 'items', [index + 1]);
            if (data.items) item.position = (index + 1) * 10;
        });

        data.totalAmount = sumItems(items);

        if (!existing || !existing.number) {
            data.number = await nextNumber(db.Requisitions, 'PR');
        }

        if (existing && existing.status_code === Status.REJECTED) {
            data.status_code = Status.NEW;
        }
    });
};
