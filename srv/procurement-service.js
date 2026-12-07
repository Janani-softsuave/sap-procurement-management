const cds = require('@sap/cds');

module.exports = class ProcurementService extends cds.ApplicationService {
    async init() {
        require('./handlers/requisitions')(this);
        require('./handlers/items')(this);
        require('./handlers/workflow')(this);
        require('./handlers/purchase-orders')(this);
        require('./handlers/audit')(this);
        require('./handlers/session')(this);
        require('./handlers/availability')(this);

        return super.init();
    }
};
