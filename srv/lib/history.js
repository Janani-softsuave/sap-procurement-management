const cds = require('@sap/cds');

const record = async (requisitionId, action, actor, fromStatus, toStatus, comment) => {
    const { ApprovalHistory } = cds.entities('procurement');
    await INSERT.into(ApprovalHistory).entries({
        requisition_ID: requisitionId,
        action_code: action,
        actor,
        fromStatus,
        toStatus,
        comment: comment || null
    });
};

module.exports = { record };
