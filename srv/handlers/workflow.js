const cds = require('@sap/cds');
const { Status, Action } = require('../lib/constants');
const { keyOf } = require('../lib/keys');
const money = require('../lib/money');
const history = require('../lib/history');
const budget = require('../lib/budget');
const status = require('../lib/status');
const { sameUser } = require('../lib/identity');
const audit = require('../lib/audit');

module.exports = (srv) => {
    const { Requisitions } = srv.entities;
    const db = cds.entities('procurement');

    const load = async (req) => {
        const requisition = await SELECT.one.from(db.Requisitions).where({ ID: keyOf(req) });
        if (!requisition) req.reject(404, 'REQUISITION_NOT_FOUND');
        return requisition;
    };

    const ensureStatus = (req, requisition, allowed) => {
        if (!allowed.includes(requisition.status_code)) {
            req.reject(409, 'INVALID_TRANSITION', [requisition.status_code]);
        }
    };

    const ensureBudget = async (req, requisition) => {
        const position = await budget.available(requisition.department_ID);
        if (!position) req.reject(400, 'DEPARTMENT_REQUIRED');
        if (money.compare(requisition.totalAmount, position.remaining) > 0) {
            req.reject(422, 'BUDGET_EXCEEDED', [
                money.format(requisition.totalAmount),
                position.remaining,
                position.department.name
            ]);
        }
        return position.department;
    };

    const refuse = async (req, requisition, reason, args) => {
        await audit.denied(req.event, reason, requisition.ID);
        req.reject(403, reason, args);
    };

    const ensureCanDecide = async (req, requisition) => {
        if (sameUser(requisition.createdBy, req.user.id)) await refuse(req, requisition, 'SELF_APPROVAL');

        const department = requisition.department_ID
            ? await SELECT.one.from(db.Departments).where({ ID: requisition.department_ID })
            : null;
        if (req.user.is('Admin')) return department;

        const name = department ? department.name : '';
        if (!department || !department.manager) await refuse(req, requisition, 'NO_DEPARTMENT_MANAGER', [name]);
        if (!sameUser(department.manager, req.user.id)) await refuse(req, requisition, 'NOT_DEPARTMENT_MANAGER', [name]);
        return department;
    };

    const move = async (req, requisition, target) => {
        const moved = await status.move(requisition.ID, requisition.status_code, target);
        if (!moved) req.reject(409, 'INVALID_TRANSITION', [requisition.status_code]);
    };

    const result = (id) => srv.read(Requisitions, id);

    srv.on('submit', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.NEW]);
        if (!requisition.department_ID) req.reject(400, 'DEPARTMENT_REQUIRED');
        await ensureBudget(req, requisition);

        await move(req, requisition, Status.SUBMITTED);
        await history.record(requisition.ID, Action.SUBMIT, req.user.id, requisition.status_code, Status.SUBMITTED);
        return result(requisition.ID);
    });

    srv.on('approve', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.SUBMITTED]);

        const department = await ensureCanDecide(req, requisition);
        if (!department) req.reject(400, 'DEPARTMENT_REQUIRED');
        if (department.currency_code !== requisition.currency_code) {
            req.reject(422, 'DEPARTMENT_CURRENCY_MISMATCH', [
                requisition.currency_code,
                department.currency_code,
                department.name
            ]);
        }

        await move(req, requisition, Status.APPROVED);

        if (!(await budget.commit(requisition))) {
            await ensureBudget(req, requisition);
            req.reject(409, 'INVALID_TRANSITION', [requisition.status_code]);
        }

        await history.record(requisition.ID, Action.APPROVE, req.user.id, requisition.status_code, Status.APPROVED, req.data.comment);
        return result(requisition.ID);
    });

    srv.on('rejectRequisition', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.SUBMITTED]);

        if (!req.data.comment || !req.data.comment.trim()) req.reject(400, 'REJECT_COMMENT_REQUIRED');
        await ensureCanDecide(req, requisition);

        await move(req, requisition, Status.REJECTED);
        await history.record(requisition.ID, Action.REJECT, req.user.id, requisition.status_code, Status.REJECTED, req.data.comment);
        return result(requisition.ID);
    });

    srv.on('cancel', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.NEW, Status.SUBMITTED, Status.APPROVED]);

        await move(req, requisition, Status.CANCELLED);

        if (requisition.status_code === Status.APPROVED) {
            const released = await budget.release(requisition.ID);
            if (!released) req.reject(409, 'BUDGET_COMMITMENT_MISSING');
        }

        await history.record(requisition.ID, Action.CANCEL, req.user.id, requisition.status_code, Status.CANCELLED, req.data.comment);
        return result(requisition.ID);
    });
};
