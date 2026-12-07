const { Status } = require('./constants');
const { sameUser } = require('./identity');

const CANCELLABLE = [Status.NEW, Status.SUBMITTED, Status.APPROVED];

const FIELDS = ['maySubmit', 'mayApprove', 'mayOrder', 'mayCancel', 'canSubmit', 'canApprove', 'canOrder', 'canCancel'];

const availability = (user, requisition, department) => {
    const admin = user.is('Admin');
    const owner = sameUser(requisition.createdBy, user.id);
    const manages = !!department && sameUser(department.manager, user.id);

    const maySubmit = admin || (user.is('Requester') && owner);
    const mayCancel = maySubmit;
    const mayApprove = !owner && (admin || (user.is('Manager') && manages));
    const mayOrder = admin || user.is('Procurement');
    const state = requisition.status_code;

    return {
        maySubmit,
        mayApprove,
        mayOrder,
        mayCancel,
        canSubmit: maySubmit && state === Status.NEW,
        canApprove: mayApprove && state === Status.SUBMITTED,
        canOrder: mayOrder && state === Status.APPROVED,
        canCancel: mayCancel && CANCELLABLE.includes(state)
    };
};

module.exports = { availability, FIELDS };
