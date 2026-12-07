const cds = require('@sap/cds');
const logout = require('./lib/logout');

cds.on('bootstrap', (app) => {
    logout.install(app, cds.env.requires.auth && cds.env.requires.auth.kind);
});
