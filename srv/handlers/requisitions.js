const cds = require('@sap/cds');
const { Status, EDITABLE_STATUSES } = require('../lib/constants');
const { nextNumber } = require('../lib/numbering');
const { sumItems, toNumber } = require('../lib/totals');
const { keyOf } = require('../lib/keys');
const vendors = require('../lib/vendors');

module.exports = (srv) => {
    const { Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    const departmentCurrency = async (departmentId) => {
        if (!departmentId) return null;
        const department = await SELECT.one.from(db.Departments).columns('currency_code').where({ ID: departmentId });
        return department && department.currency_code;
    };

    srv.before('NEW', Requisitions.drafts, async (req) => {
        req.data.requester = req.user.id;
        req.data.status_code = Status.NEW;
        req.data.currency_code = (await departmentCurrency(req.data.department_ID)) || req.data.currency_code || 'INR';
    });

    srv.before('EDIT', Requisitions, async (req) => {
        const requisition = await SELECT.one.from(db.Requisitions).columns('status_code').where({ ID: keyOf(req) });
        if (requisition && !EDITABLE_STATUSES.includes(requisition.status_code)) {
            req.reject(409, 'REQUISITION_NOT_EDITABLE', [requisition.status_code]);
        }
    });

    srv.before('DELETE', Requisitions, async (req) => {
        const id = keyOf(req);
        const requisition = await SELECT.one.from(db.Requisitions).columns('status_code').where({ ID: id });
        if (!requisition) return;

        const recorded = await SELECT.one.from(db.ApprovalHistory).columns('ID').where({ requisition_ID: id });
        if (requisition.status_code !== Status.NEW || recorded) {
            req.reject(409, 'REQUISITION_NOT_DELETABLE', [requisition.status_code]);
        }
    });

    srv.before('PATCH', Requisitions.drafts, async (req) => {
        const currency = await departmentCurrency(req.data.department_ID);
        if (currency) req.data.currency_code = currency;
    });

    srv.before(['CREATE', 'UPDATE'], Requisitions, async (req) => {
        const data = req.data;
        const existing = data.ID
            ? await SELECT.one.from(db.Requisitions).columns('status_code', 'number', 'currency_code').where({ ID: data.ID })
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

        const blocked = await vendors.blockedAmong(items.map((item) => item.vendor_ID));
        blocked.forEach((vendor) => req.error(400, 'VENDOR_BLOCKED', 'items', [vendor.name]));

        const currency = data.currency_code || (existing && existing.currency_code);
        const catalogIds = [...new Set(items.map((item) => item.catalogItem_ID).filter(Boolean))];
        const catalogCurrencies = {};
        if (catalogIds.length > 0) {
            const catalogItems = await SELECT.from(db.CatalogItems).columns('ID', 'currency_code').where({ ID: { in: catalogIds } });
            catalogItems.forEach((catalogItem) => { catalogCurrencies[catalogItem.ID] = catalogItem.currency_code; });
        }

        items.forEach((item, index) => {
            const catalogCurrency = catalogCurrencies[item.catalogItem_ID];
            if (catalogCurrency && catalogCurrency !== currency) {
                req.error(400, 'CURRENCY_MISMATCH', 'items', [index + 1, catalogCurrency, currency]);
            }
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
