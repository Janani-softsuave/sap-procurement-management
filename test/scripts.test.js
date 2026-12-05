const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const YAML = require('yaml');

const server = cds.test(__dirname + '/..');

const { derive, render, SOURCE, TARGET } = require('../scripts/derive-trial-descriptor');
const { preflight, exitCode, render: renderPreflight, parseTarget } = require('../scripts/preflight');
const { load, validate, PLACEHOLDER } = require('../scripts/load-master-data');
const smoke = require('../scripts/smoke-test');

const root = path.join(__dirname, '..');
const base = () => `${server.url}/odata/v4/procurement`;

const alice = { user: 'alice:alice' };
const bob = { user: 'bob:bob' };
const carol = { user: 'carol:carol' };
const admin = { user: 'admin:admin' };

describe('Trial descriptor', () => {
    const full = YAML.parse(fs.readFileSync(SOURCE, 'utf8'));
    const trial = YAML.parse(fs.readFileSync(TARGET, 'utf8'));

    test('the committed file is exactly what the derivation produces from mta.yaml', () => {
        expect(fs.readFileSync(TARGET, 'utf8')).toBe(render(derive(full)));
    });

    test('it differs from the full descriptor only by the audit log service and the console switch', () => {
        const names = (list) => list.map((entry) => entry.name);

        expect(names(full.resources).filter((name) => !names(trial.resources).includes(name))).toEqual(['procurement-auditlog']);
        expect(names(trial.modules)).toEqual(names(full.modules));
        for (const module of trial.modules) expect(names(module.requires || [])).not.toContain('procurement-auditlog');

        const service = trial.modules.find((module) => module.name === 'procurement-srv');
        expect(JSON.parse(service.properties.CDS_CONFIG)).toEqual({ requires: { 'audit-log': { kind: 'audit-log-to-console' } } });
        expect(trial.ID).toBe(full.ID);
        expect(trial.version).toBe(full.version);
    });

    test('the console switch makes the production profile use the console audit log without any binding', () => {
        const service = trial.modules.find((module) => module.name === 'procurement-srv');
        const kind = execFileSync(process.execPath, ['-e', "process.stdout.write(require('@sap/cds').env.requires['audit-log'].kind)"], {
            cwd: root,
            env: { ...process.env, NODE_ENV: 'production', CDS_CONFIG: service.properties.CDS_CONFIG },
            encoding: 'utf8'
        });

        expect(kind).toBe('audit-log-to-console');
    });

    test('every dependency of the trial descriptor is satisfied by a resource or by a module', () => {
        const provided = new Set(trial.modules.flatMap((module) => (module.provides || []).map((entry) => entry.name)));
        const resources = new Set(trial.resources.map((resource) => resource.name));
        const required = [...trial.modules, ...trial.resources].flatMap((entry) => (entry.requires || []).map((dependency) => dependency.name));

        expect(required.length).toBeGreaterThan(0);
        for (const name of required) expect([name, resources.has(name) || provided.has(name)]).toEqual([name, true]);
    });

    test('both descriptors limit the memory of the service and of the database deployer', () => {
        for (const descriptor of [full, trial]) {
            const parameters = (name) => descriptor.modules.find((module) => module.name === name).parameters;
            expect(parameters('procurement-srv').memory).toBe('512M');
            expect(parameters('procurement-db-deployer').memory).toBe('256M');
        }
    });
});

describe('Preflight', () => {
    const marketplace = (plans) => `Getting service plan information for service offering x in org acme / space dev\n\nbroker: x\n   plan   description   free or paid   costs\n${plans.map((plan) => `   ${plan}   description   free`).join('\n')}\n`;
    const output = (stdout) => ({ status: 0, stdout, stderr: '' });

    const healthy = () => ({
        'cf version': output('cf version 8.7.0+abc.2023-01-01'),
        'cf plugins': output('Listing installed plugins...\nplugin     version\nmultiapps  3.4.0   deploy'),
        'mbt --version': output('Cloud MTA Build Tool version 1.2.53'),
        'make --version': output('GNU Make 4.3'),
        'cf target': output('API endpoint:   https://api.cf.eu10.hana.ondemand.com\nuser:           someone\norg:            acme\nspace:          dev'),
        'cf marketplace -e xsuaa': output(marketplace(['application', 'broker'])),
        'cf marketplace -e hana': output(marketplace(['hdi-shared', 'sbss'])),
        'cf marketplace -e html5-apps-repo': output(marketplace(['app-host', 'app-runtime'])),
        'cf marketplace -e auditlog': output(marketplace(['premium'])),
        'cf apps': output('name   requested state\n'),
        'cf services': output('name   offering\n')
    });

    const runner = (table) => (command, args) => table[`${command} ${args.join(' ')}`] || { status: null, stdout: '', stderr: '' };
    const find = (results, fragment) => results.find((entry) => entry.name.includes(fragment));

    test('a prepared environment passes and leaves only the HANA Cloud instance to be checked by hand', () => {
        const results = preflight({ run: runner(healthy()), variant: 'full', nodeVersion: '22.11.0' });

        expect(exitCode(results)).toBe(0);
        expect(results.filter((entry) => entry.status === 'fail')).toEqual([]);
        expect(results.filter((entry) => entry.status === 'unknown').map((entry) => entry.name)).toEqual(['SAP HANA Cloud instance']);
    });

    test('an empty machine fails every tool check and does not guess about the services', () => {
        const results = preflight({ run: runner({}), variant: 'trial', nodeVersion: '22.11.0' });

        expect(exitCode(results)).toBe(1);
        for (const name of ['Cloud Foundry CLI', 'multiapps', 'MTA Build Tool', 'GNU make', 'login and target']) {
            expect(find(results, name).status).toBe('fail');
            expect(find(results, name).fix).toBeTruthy();
        }
        expect(find(results, 'Service xsuaa').status).toBe('unknown');
        expect(find(results, 'Service hana').status).toBe('unknown');
    });

    test('a build tool that exits successfully but prints nothing is reported as missing', () => {
        const table = { ...healthy(), 'mbt --version': output('') };
        expect(find(preflight({ run: runner(table), variant: 'trial', nodeVersion: '22.11.0' }), 'MTA Build Tool').status).toBe('fail');
    });

    test('a missing service plan is named in the result', () => {
        const table = { ...healthy(), 'cf marketplace -e html5-apps-repo': output(marketplace(['app-host'])) };
        const result = find(preflight({ run: runner(table), variant: 'trial', nodeVersion: '22.11.0' }), 'html5-apps-repo');

        expect(result.status).toBe('fail');
        expect(result.detail).toContain('app-runtime');
    });

    test('a service that is not entitled at all fails with the entitlement step', () => {
        const table = { ...healthy(), 'cf marketplace -e hana': { status: 1, stdout: '', stderr: 'Service offering hana not found' } };
        const result = find(preflight({ run: runner(table), variant: 'trial', nodeVersion: '22.11.0' }), 'Service hana');

        expect(result.status).toBe('fail');
        expect(result.fix).toMatch(/Entitlements/);
    });

    test('the trial variant does not require the audit log service but the full variant does', () => {
        const table = { ...healthy(), 'cf marketplace -e auditlog': { status: 1, stdout: '', stderr: 'Service offering auditlog not found' } };

        const trial = preflight({ run: runner(table), variant: 'trial', nodeVersion: '22.11.0' });
        expect(find(trial, 'auditlog').status).toBe('skip');
        expect(exitCode(trial)).toBe(0);

        const full = preflight({ run: runner(table), variant: 'full', nodeVersion: '22.11.0' });
        expect(find(full, 'auditlog').status).toBe('fail');
        expect(exitCode(full)).toBe(1);
    });

    test('an older Node.js version is a warning and an earlier deployment is reported as an update', () => {
        const table = { ...healthy(), 'cf apps': output('name   requested state\nprocurement-srv   started\nprocurement-approuter   started\n') };
        const results = preflight({ run: runner(table), variant: 'trial', nodeVersion: '20.1.0' });

        expect(find(results, 'Node.js').status).toBe('warn');
        expect(find(results, 'Earlier deployment').detail).toContain('procurement-srv');
        expect(exitCode(results)).toBe(0);
    });

    test('the target is read from the cf output and the report is readable text', () => {
        expect(parseTarget(healthy()['cf target'].stdout)).toEqual({ api: 'https://api.cf.eu10.hana.ondemand.com', org: 'acme', space: 'dev' });

        const text = renderPreflight(preflight({ run: runner({}), variant: 'trial', nodeVersion: '22.11.0' }));
        expect(text).toContain('[FAIL] Cloud Foundry CLI');
        expect(text).toContain('To resolve:');
    });
});

describe('Master data loader', () => {
    const data = () => ({
        departments: [{ ID: 'MD1', name: 'Loader Department', costCenter: 'CC9100', manager: 'bob', annualBudget: 50000, currency_code: 'INR' }],
        vendors: [
            { vendorNumber: 'V8101', name: 'Loader Vendor One', country_code: 'DE', email: 'one@loader.example', paymentTerms: 'Net 30' },
            { vendorNumber: 'V8102', name: "Loader Vendor O'Two", country_code: 'DE', email: 'two@loader.example', paymentTerms: 'Net 45' }
        ],
        catalogItems: [
            { itemNumber: 'LD-0001', description: 'Loader item one', category_code: 'IT', unit: 'EA', unitPrice: 100, currency_code: 'INR', vendor: 'V8101' },
            { itemNumber: 'LD-0002', description: 'Loader item two', category_code: 'OFFICE', unit: 'EA', unitPrice: 50, currency_code: 'INR', vendor: 'V8102' }
        ]
    });

    const get = async (resource, credentials = admin) => {
        const response = await fetch(`${base()}${resource}`, {
            headers: { authorization: `Basic ${Buffer.from(credentials.user).toString('base64')}`, accept: 'application/json' }
        });
        return response.json();
    };

    test('it creates departments, vendors and catalog items and links the items to their vendors', async () => {
        const summary = await load({ base: base(), data: data(), admin, procurement: carol });

        expect(summary.departments.created).toEqual(['MD1']);
        expect(summary.vendors.created).toEqual(['V8101', 'V8102']);
        expect(summary.catalogItems.created).toEqual(['LD-0001', 'LD-0002']);

        const vendors = (await get("/Vendors?$filter=vendorNumber eq 'V8101'&$select=ID")).value;
        const items = (await get("/CatalogItems?$filter=itemNumber eq 'LD-0001'&$select=vendor_ID")).value;
        expect(items[0].vendor_ID).toBe(vendors[0].ID);
        expect(Number((await get("/Departments('MD1')")).committedAmount)).toBe(0);
    });

    test('running it again changes nothing and keeps the existing records', async () => {
        const changed = data();
        changed.departments[0].annualBudget = 1;
        changed.catalogItems[0].unitPrice = 1;

        const summary = await load({ base: base(), data: changed, admin, procurement: carol });

        expect(summary.departments).toEqual({ created: [], existing: ['MD1'] });
        expect(summary.vendors.created).toEqual([]);
        expect(summary.catalogItems.created).toEqual([]);
        expect(Number((await get("/Departments('MD1')")).annualBudget)).toBe(50000);
    });

    test('a vendor name with an apostrophe is handled', async () => {
        const vendors = (await get("/Vendors?$filter=vendorNumber eq 'V8102'&$select=name")).value;
        expect(vendors[0].name).toBe("Loader Vendor O'Two");
    });

    test('a role without permission cannot load departments and the error says why', async () => {
        const rejected = data();
        rejected.departments[0].ID = 'MD2';

        await expect(load({ base: base(), data: rejected, admin: carol, procurement: carol })).rejects.toThrow(/Departments|MD2/);
    });

    test('the example file is refused until the managers are replaced', () => {
        const example = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'master-data.example.json'), 'utf8'));
        const problems = validate(example);

        expect(problems.length).toBeGreaterThan(0);
        for (const department of example.departments) expect(department.manager).toBe(PLACEHOLDER);
        expect(problems.every((problem) => problem.includes('manager'))).toBe(true);

        for (const department of example.departments) department.manager = 'someone@example.com';
        expect(validate(example)).toEqual([]);
    });

    test('incomplete or inconsistent data is reported before anything is written', async () => {
        const broken = data();
        delete broken.departments[0].annualBudget;
        broken.catalogItems[0].vendor = 'V0000';
        broken.catalogItems[1].currency_code = 'USD';

        const problems = validate(broken);
        expect(problems).toEqual(expect.arrayContaining([
            expect.stringContaining('annualBudget'),
            expect.stringContaining('vendor V0000'),
            expect.stringContaining('USD')
        ]));
        await expect(load({ base: base(), data: broken, admin, procurement: carol })).rejects.toThrow('not valid');
        expect((await get("/Departments('MD3')")).error).toBeDefined();
    });

    test('the example data of the repository is consistent once the managers are set', () => {
        const example = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'master-data.example.json'), 'utf8'));
        example.departments.forEach((department) => { department.manager = 'someone@example.com'; });

        expect(validate(example)).toEqual([]);
        expect(example.catalogItems.length).toBeGreaterThan(1);
        expect(new Set(example.catalogItems.map((item) => item.vendor)).size).toBeGreaterThan(1);
    });
});

describe('Smoke test', () => {
    const sampleItems = [['MAT-1001', 2], ['MAT-2001', 1]];
    const users = { requester: alice, manager: bob, buyer: carol };

    test('the complete workflow passes with a requester, a department manager and a buyer', async () => {
        const outcome = await smoke.run({ base: base(), users, department: 'IT', items: sampleItems });

        expect(outcome.results.filter((entry) => !entry.ok)).toEqual([]);
        expect(outcome.ok).toBe(true);
        expect(outcome.requisition).toMatch(/^PR-\d{6}$/);
        expect(outcome.results.length).toBeGreaterThanOrEqual(13);
    });

    test('it can be repeated and creates a new requisition each time', async () => {
        const first = await smoke.run({ base: base(), users, department: 'IT', items: [['MAT-1002', 1]] });
        const second = await smoke.run({ base: base(), users, department: 'IT', items: [['MAT-1002', 1]] });

        expect(first.ok && second.ok).toBe(true);
        expect(first.requisition).not.toBe(second.requisition);
    });

    test('it stops with a clear message when one person plays requester and manager', async () => {
        const outcome = await smoke.run({ base: base(), users: { ...users, requester: bob }, department: 'IT', items: sampleItems });

        expect(outcome.ok).toBe(false);
        expect(outcome.results[0].ok).toBe(false);
        expect(outcome.results[0].detail).toContain('two different users');
    });

    test('it reports a department or catalog item that does not exist instead of passing', async () => {
        const department = await smoke.run({ base: base(), users, department: 'NOPE', items: sampleItems });
        expect(department.ok).toBe(false);
        expect(department.results.find((entry) => !entry.ok).name).toContain('department');

        const item = await smoke.run({ base: base(), users, department: 'IT', items: [['MISSING-ITEM', 1]] });
        expect(item.ok).toBe(false);
        expect(item.results.find((entry) => !entry.ok).detail).toContain('MISSING-ITEM');
    });

    test('it fails when a role does not have the permission the workflow needs', async () => {
        const outcome = await smoke.run({ base: base(), users: { ...users, manager: alice }, department: 'IT', items: sampleItems });

        expect(outcome.ok).toBe(false);
        expect(outcome.results.some((entry) => !entry.ok && entry.name.includes('approves'))).toBe(true);
    });

});
