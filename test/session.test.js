const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);
const logout = require('../srv/lib/logout');

const { GET } = server;
const { alice, bob, base } = api;
const carol = { auth: { username: 'carol', password: 'carol' } };
const admin = { auth: { username: 'admin', password: 'admin' } };

const root = path.join(__dirname, '..');
const read = (...segments) => fs.readFileSync(path.join(root, ...segments), 'utf8');
const loadModule = (file) => {
    let exported;
    const sandbox = { sap: { ui: { define: (dependencies, factory) => { exported = factory(); } } } };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox);
    return exported;
};

describe('The signed-in user', () => {
    test.each([
        ['alice', alice, ['Requester']],
        ['bob', bob, ['Requester', 'Manager']],
        ['carol', carol, ['Procurement']],
        ['admin', admin, ['Admin']]
    ])('%s is reported with the roles of the login', async (id, user, roles) => {
        const { data } = await GET(`${base}/me()`, user);

        expect(data.id).toBe(id);
        expect(data.roles).toEqual(roles);
    });

    test('nobody can ask without logging in', async () => {
        const response = await GET(`${base}/me()`, { validateStatus: () => true });

        expect(response.status).toBe(401);
    });
});

describe('Logging out locally', () => {
    test('the logout address needs no login and asks the browser to forget its credentials', async () => {
        const response = await GET('/logout', { validateStatus: () => true });

        expect(response.status).toBe(401);
        expect(response.headers['www-authenticate']).toBe('Basic realm="Users"');
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.data).toContain('You have been logged out');
        expect(response.data).toContain('Log in again');
    });

    test('the realm is the one the login prompt uses, otherwise the browser would keep the credentials', async () => {
        const prompt = await GET(`${base}/me()`, { validateStatus: () => true });

        expect(prompt.headers['www-authenticate']).toBe('Basic realm="Users"');
    });

    test('the login link leads to the dashboard', () => {
        expect(logout.page).toContain('href="/dashboard/webapp/index.html"');
    });

    test('the route exists only for mocked and basic authentication, never behind XSUAA', () => {
        const routes = [];
        const app = { get: (route) => routes.push(route) };

        expect(logout.install(app, 'xsuaa')).toBe(false);
        expect(logout.install(app, 'ias')).toBe(false);
        expect(routes).toEqual([]);
        expect(logout.install(app, 'mocked')).toBe(true);
        expect(logout.install(app, 'basic')).toBe(true);
        expect(routes).toEqual(['/logout', '/logout']);
    });
});

describe('Logging out on SAP BTP', () => {
    test('the approuter ends the session and sends the user back to the login', () => {
        const router = JSON.parse(read('app', 'router', 'xs-app.json'));

        expect(router.logout).toEqual({ logoutEndpoint: '/logout', logoutPage: '/' });
    });

    test('the applications reach the approuter logout from wherever they are served', () => {
        const navigation = loadModule(path.join(root, 'app', 'dashboard', 'webapp', 'model', 'navigation.js'));
        const requisitions = loadModule(path.join(root, 'app', 'requisitions', 'webapp', 'ext', 'Session.js'));

        for (const module of [navigation, requisitions]) {
            expect(module.logoutUrl('/procurementdashboard/index.html')).toBe('/logout');
            expect(module.logoutUrl('/procurementrequisitions/index.html')).toBe('/logout');
            expect(module.logoutUrl('/approuter/procurementrequisitions/index.html')).toBe('/approuter/logout');
        }
        expect(navigation.logoutUrl('/dashboard/webapp/index.html')).toBe('/logout');
        expect(requisitions.logoutUrl('/requisitions/webapp/index.html')).toBe('/logout');
        expect(navigation.logoutUrl('/cp.portal/site')).toBeNull();
    });
});

describe('The log out buttons', () => {
    test('the dashboard shows who is signed in and offers Log out', () => {
        const view = read('app', 'dashboard', 'webapp', 'view', 'Dashboard.view.xml');
        const controller = read('app', 'dashboard', 'webapp', 'controller', 'Dashboard.controller.js');

        expect(view).toContain('press=".onLogout"');
        expect(view).toContain('{view>/user}');
        expect(view).toContain('{view>/roles}');
        expect(controller).toContain('navigation.logoutUrl(window.location.pathname)');
        expect(controller).toContain('navigation.userUrl');
    });

    test('the dashboard asks the service the same address that the service exposes', () => {
        const navigation = loadModule(path.join(root, 'app', 'dashboard', 'webapp', 'model', 'navigation.js'));

        expect(navigation.userUrl).toBe('/odata/v4/procurement/me()');
    });

    test('the requisitions list has a Log out action', () => {
        const manifest = JSON.parse(read('app', 'requisitions', 'webapp', 'manifest.json'));
        const settings = manifest['sap.ui5'].routing.targets.RequisitionsList.options.settings;
        const action = settings.controlConfiguration['@com.sap.vocabularies.UI.v1.LineItem'].actions.Logout;

        expect(action.press).toBe('procurement.requisitions.ext.Session.logout');
        expect(action.requiresSelection).toBe(false);
        expect(read('app', 'requisitions', 'webapp', 'i18n', 'i18n.properties')).toContain('logout=Log out');
    });
});
