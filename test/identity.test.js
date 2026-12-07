const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { POST } = server;
const { alice, bob, ids, action, requisition, failure } = api;

const { sameUser } = require('../srv/lib/identity');
const { _get_user_factory: userFactory } = require('@sap/cds/lib/srv/middlewares/auth/jwt-auth');

const XSAPPNAME = 'sap-procurement-management-dev-space';
const NON_SCOPE_ROLES = ['authenticated-user', 'any', 'system-user', 'internal-user'];

const token = (payload) => ({ token: { getPayload: () => payload, getClientId: () => payload.cid } });

const rolesInModel = async () => {
    const model = await cds.load([path.join(__dirname, '..', 'srv'), path.join(__dirname, '..', 'db')]);
    const roles = new Set();
    const collect = (value) => [].concat(value || []).forEach((role) => roles.add(role));
    for (const definition of Object.values(model.definitions)) {
        collect(definition['@requires']);
        for (const rule of definition['@restrict'] || []) collect(rule.to);
    }
    return [...roles].filter((role) => !NON_SCOPE_ROLES.includes(role));
};

describe('Identity comparison', () => {
    test.each([
        ['bob', 'bob', true],
        ['Bob@Corp.com', 'bob@corp.com', true],
        ['  bob  ', 'BOB', true],
        ['bob', 'bobby', false],
        ['bob', 'alice', false],
        ['', '', false],
        [null, null, false],
        [undefined, 'bob', false],
        ['bob', undefined, false]
    ])('%p and %p match: %p', (left, right, expected) => {
        expect(sameUser(left, right)).toBe(expected);
    });
});

describe('Department manager mapping', () => {
    beforeAll(async () => {
        await api.createDepartment('IU', { manager: 'BOB' });
        await api.createDepartment('IW', { manager: '  Bob ' });
        await api.createDepartment('IO', { manager: 'bobby' });
    });

    test.each(['IU', 'IW'])('a manager stored with different case or spacing can decide in %s', async (department) => {
        const id = await api.submitted(alice, department, [[ids.chair, 1]]);

        expect((await POST(action(id, 'approve'), {}, bob)).status).toBe(200);
        expect((await requisition(id)).status_code).toBe('APPROVED');
    });

    test('a user whose name only starts like the manager is not accepted', async () => {
        const id = await api.submitted(alice, 'IO', [[ids.chair, 1]]);

        const refused = await failure(POST(action(id, 'approve'), {}, bob));
        expect(refused.status).toBe(403);
        expect(refused.body).toContain('NOT_DEPARTMENT_MANAGER');
    });

    test('nobody can decide on a requisition they created, whatever the case of the manager entry', async () => {
        const id = await api.submitted(bob, 'IU', [[ids.chair, 1]]);

        const refused = await failure(POST(action(id, 'approve'), {}, bob));
        expect(refused.status).toBe(403);
        expect(refused.body).toContain('SELF_APPROVAL');
    });
});

describe('XSUAA identity and role mapping', () => {
    const factory = userFactory({ clientid: 'client' }, XSAPPNAME, 'xsuaa');

    test('the user id is the user_name claim and scopes become roles without the application prefix', () => {
        const user = factory(token({
            user_name: 'Bob@Corp.com',
            email: 'bob@corp.com',
            grant_type: 'authorization_code',
            scope: [`${XSAPPNAME}.Requester`, `${XSAPPNAME}.Manager`, 'openid']
        }));

        expect(user.id).toBe('Bob@Corp.com');
        expect(user.is('Manager')).toBe(true);
        expect(user.is('Requester')).toBe(true);
        expect(user.is('Admin')).toBe(false);
        expect(user.attr.logonName).toBe('Bob@Corp.com');
        expect(sameUser(user.id, 'bob@corp.com')).toBe(true);
    });

    test('client credentials tokens are mapped to the system user, not to a named person', () => {
        const user = factory(token({
            user_name: 'ignored',
            cid: 'other-client',
            grant_type: 'client_credentials',
            scope: [`${XSAPPNAME}.Manager`]
        }));

        expect(user.id).toBe('system');
        expect(user.is('system-user')).toBe(true);
    });

    test('every role used by the service is defined as a scope and a role template in xs-security.json', async () => {
        const security = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'xs-security.json'), 'utf8'));
        const scopes = security.scopes.map((scope) => scope.name.replace('$XSAPPNAME.', ''));
        const templates = security['role-templates'].map((template) => template.name);
        const collected = security['role-collections'].flatMap((collection) =>
            collection['role-template-references'].map((reference) => reference.replace('$XSAPPNAME.', '')));

        const roles = await rolesInModel();
        expect(roles.sort()).toEqual(['Admin', 'Manager', 'Procurement', 'Requester']);
        for (const role of roles) {
            expect(scopes).toContain(role);
            expect(templates).toContain(role);
            expect(collected).toContain(role);
        }
    });
});
