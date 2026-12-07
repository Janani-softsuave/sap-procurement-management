const cds = require('@sap/cds');
const { sumItems } = require('../lib/totals');
const { keyOf } = require('../lib/keys');

module.exports = (srv) => {
    const { RequisitionItems, Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    const recalculate = async (requisitionId) => {
        if (!requisitionId) return;
        const items = await SELECT.from(RequisitionItems.drafts).where({ requisition_ID: requisitionId });
        await UPDATE(Requisitions.drafts).set({ totalAmount: sumItems(items) }).where({ ID: requisitionId });
    };

    const parentOf = async (itemId) => {
        const item = await SELECT.one.from(RequisitionItems.drafts).columns('requisition_ID').where({ ID: itemId });
        return item && item.requisition_ID;
    };

    srv.before('DELETE', RequisitionItems, (req) => {
        req.reject(409, 'ITEM_CHANGE_DRAFT_ONLY');
    });

    srv.before('PATCH', RequisitionItems.drafts, async (req) => {
        if (!req.data.catalogItem_ID) return;
        const catalogItem = await SELECT.one.from(db.CatalogItems).where({ ID: req.data.catalogItem_ID });
        if (!catalogItem) return;
        req.data.description = catalogItem.description;
        req.data.category_code = catalogItem.category_code;
        req.data.unit = catalogItem.unit;
        req.data.unitPrice = catalogItem.unitPrice;
        req.data.vendor_ID = catalogItem.vendor_ID;
    });

    srv.after('PATCH', RequisitionItems.drafts, async (_, req) => {
        await recalculate(await parentOf(keyOf(req)));
    });

    srv.before('DELETE', RequisitionItems.drafts, async (req) => {
        req.context.parentRequisition = await parentOf(keyOf(req));
    });

    srv.after('DELETE', RequisitionItems.drafts, async (_, req) => {
        await recalculate(req.context.parentRequisition);
    });
};
