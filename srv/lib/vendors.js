const cds = require('@sap/cds');
const { VendorStatus } = require('./constants');

const blockedAmong = async (vendorIds) => {
    const ids = [...new Set(vendorIds.filter(Boolean))];
    if (ids.length === 0) return [];

    const { Vendors } = cds.entities('procurement');
    return SELECT.from(Vendors).columns('name').where({ ID: { in: ids }, status_code: VendorStatus.BLOCKED });
};

module.exports = { blockedAmong };
