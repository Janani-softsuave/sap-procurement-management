const cds = require('@sap/cds');
const { availability, FIELDS } = require('../lib/availability');

module.exports = (srv) => {
    const { Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    srv.after('READ', Requisitions, async (result, req) => {
        const rows = (Array.isArray(result) ? result : [result]).filter((row) => row && row.ID && FIELDS.some((field) => field in row));
        if (!rows.length) return;

        const ids = [...new Set(rows.map((row) => row.ID))];
        const stored = await SELECT.from(db.Requisitions).columns('ID', 'createdBy', 'status_code', 'department_ID').where({ ID: { in: ids } });
        const byId = new Map(stored.map((requisition) => [requisition.ID, requisition]));

        const departmentIds = [...new Set(stored.map((requisition) => requisition.department_ID).filter(Boolean))];
        const departments = departmentIds.length
            ? await SELECT.from(db.Departments).columns('ID', 'manager').where({ ID: { in: departmentIds } })
            : [];
        const managers = new Map(departments.map((department) => [department.ID, department]));

        for (const row of rows) {
            const requisition = byId.get(row.ID);
            if (!requisition) continue;
            Object.assign(row, availability(req.user, requisition, managers.get(requisition.department_ID)));
        }
    });
};
