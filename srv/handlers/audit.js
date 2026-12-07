const cds = require('@sap/cds');
const { keyOf } = require('../lib/keys');
const money = require('../lib/money');
const audit = require('../lib/audit');

module.exports = (srv) => {
    const { Requisitions, Vendors, CatalogItems, Departments } = srv.entities;
    const db = cds.entities('procurement');

    const tracked = [
        [Vendors, db.Vendors, [{ name: 'status_code' }]],
        [CatalogItems, db.CatalogItems, [{ name: 'unitPrice', amount: true }, { name: 'currency_code' }, { name: 'vendor_ID' }]],
        [Departments, db.Departments, [{ name: 'manager' }, { name: 'annualBudget', amount: true }, { name: 'currency_code' }]]
    ];

    const text = (value) => (value === null || value === undefined ? null : String(value));

    const differs = (field, before, after) =>
        field.amount ? money.compare(before, after) !== 0 : text(before) !== text(after);

    for (const event of Object.keys(audit.OPERATIONS)) {
        srv.after(event, Requisitions, (requisition) => audit.operation(event, requisition));
    }

    const previous = new WeakMap();

    for (const [entity, table, fields] of tracked) {
        const columns = fields.map((field) => field.name);

        srv.before('UPDATE', entity, async (req) => {
            previous.set(req, await SELECT.one.from(table).columns(columns).where({ ID: keyOf(req) }));
        });

        srv.after('UPDATE', entity, async (_, req) => {
            const before = previous.get(req) || {};
            const attributes = fields
                .filter((field) => field.name in req.data && differs(field, before[field.name], req.data[field.name]))
                .map((field) => ({ name: field.name, old: text(before[field.name]), new: text(req.data[field.name]) }));
            if (attributes.length > 0) await audit.configurationChange(table.name, keyOf(req), attributes);
        });

        srv.after('CREATE', entity, async (result) => {
            const attributes = fields
                .filter((field) => text(result[field.name]) !== null)
                .map((field) => ({ name: field.name, new: text(result[field.name]) }));
            if (attributes.length > 0) await audit.configurationChange(table.name, result.ID, attributes);
        });
    }
};
