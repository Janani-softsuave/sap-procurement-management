const cds = require('@sap/cds');

const move = async (requisitionId, from, to) => {
    const { Requisitions } = cds.entities('procurement');
    const moved = await UPDATE(Requisitions).set({ status_code: to }).where({ ID: requisitionId, status_code: from });
    return moved > 0;
};

module.exports = { move };
