const Status = Object.freeze({
    NEW: 'NEW',
    SUBMITTED: 'SUBMITTED',
    APPROVED: 'APPROVED',
    REJECTED: 'REJECTED',
    ORDERED: 'ORDERED',
    CANCELLED: 'CANCELLED'
});

const Action = Object.freeze({
    SUBMIT: 'SUBMIT',
    APPROVE: 'APPROVE',
    REJECT: 'REJECT',
    CANCEL: 'CANCEL',
    ORDER: 'ORDER'
});

const VendorStatus = Object.freeze({
    ACTIVE: 'ACTIVE',
    ONHOLD: 'ONHOLD',
    BLOCKED: 'BLOCKED'
});

const EDITABLE_STATUSES = [Status.NEW, Status.REJECTED];

module.exports = { Status, Action, VendorStatus, EDITABLE_STATUSES };
