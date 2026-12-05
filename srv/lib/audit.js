const cds = require('@sap/cds');
const money = require('./money');

const LOG = cds.log('audit');

const OPERATIONS = {
    submit: 'REQUISITION_SUBMIT',
    approve: 'REQUISITION_APPROVE',
    rejectRequisition: 'REQUISITION_REJECT',
    cancel: 'REQUISITION_CANCEL',
    createPurchaseOrders: 'PURCHASE_ORDERS_CREATE'
};

const connect = () => cds.connect.to('audit-log');

const summary = (requisition) => ({
    requisitionId: requisition.ID,
    requisition: requisition.number,
    department: requisition.department_ID,
    amount: money.format(requisition.totalAmount),
    currency: requisition.currency_code,
    status: requisition.status_code
});

const operation = async (event, requisition) => {
    const audit = await connect();
    await audit.log('SecurityEvent', { data: { action: OPERATIONS[event], ...summary(requisition) } });
};

const denied = async (event, reason, requisitionId) => {
    try {
        const audit = cds.unboxed(await connect());
        await audit.log('SecurityEvent', { data: { action: `${OPERATIONS[event]}_DENIED`, reason, requisitionId } });
    } catch (error) {
        LOG.error('Audit log entry for a denied operation could not be written', error);
    }
};

const configurationChange = async (type, id, attributes) => {
    const audit = await connect();
    await audit.log('ConfigurationModified', { object: { type, id: { ID: id } }, attributes });
};

module.exports = { OPERATIONS, operation, denied, configurationChange };
