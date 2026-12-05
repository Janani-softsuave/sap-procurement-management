const cds = require('@sap/cds');
const { Status, Action } = require('../lib/constants');
const { keyOf } = require('../lib/keys');
const { toNumber } = require('../lib/totals');
const history = require('../lib/history');
const budget = require('../lib/budget');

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
        const total = toNumber(requisition.totalAmount);
        if (total > position.remaining) {
            req.reject(422, 'BUDGET_EXCEEDED', [
                total.toFixed(2),
                position.remaining.toFixed(2),
                position.department.name
            ]);
        }
        return position.department;
    };

    const transition = async (requisition, action, actor, target, comment) => {
        await UPDATE(db.Requisitions).set({ status_code: target }).where({ ID: requisition.ID });
        await history.record(requisition.ID, action, actor, requisition.status_code, target, comment);
    };

    const result = (id) => srv.read(Requisitions, id);

    srv.on('submit', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.NEW]);
        if (!requisition.department_ID) req.reject(400, 'DEPARTMENT_REQUIRED');
        await ensureBudget(req, requisition);
        await transition(requisition, Action.SUBMIT, req.user.id, Status.SUBMITTED);
        return result(requisition.ID);
    });

    srv.on('approve', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.SUBMITTED]);

        if (requisition.createdBy === req.user.id) req.reject(403, 'SELF_APPROVAL');

        const department = await ensureBudget(req, requisition);
        if (!req.user.is('Admin') && department.manager && department.manager !== req.user.id) {
            req.reject(403, 'NOT_DEPARTMENT_MANAGER', [department.name]);
        }

        await budget.commit(requisition.department_ID, toNumber(requisition.totalAmount));
        await transition(requisition, Action.APPROVE, req.user.id, Status.APPROVED, req.data.comment);
        return result(requisition.ID);
    });

    srv.on('rejectRequisition', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.SUBMITTED]);

        if (!req.data.comment || !req.data.comment.trim()) req.reject(400, 'REJECT_COMMENT_REQUIRED');
        if (requisition.createdBy === req.user.id) req.reject(403, 'SELF_APPROVAL');

        await transition(requisition, Action.REJECT, req.user.id, Status.REJECTED, req.data.comment);
        return result(requisition.ID);
    });

    srv.on('cancel', Requisitions, async (req) => {
        const requisition = await load(req);
        ensureStatus(req, requisition, [Status.NEW, Status.SUBMITTED, Status.APPROVED]);

        if (requisition.status_code === Status.APPROVED) {
            await budget.release(requisition.department_ID, toNumber(requisition.totalAmount));
        }

        await transition(requisition, Action.CANCEL, req.user.id, Status.CANCELLED, req.data.comment);
        return result(requisition.ID);
    });
};
