const cds = require('@sap/cds');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const cdsBin = require.resolve('@sap/cds-dk/bin/cds.js');

const PRINT_CONFIGURATION = `
    const cds = require('@sap/cds');
    const { requires, features } = cds.env;
    process.stdout.write(JSON.stringify({
        db: requires.db,
        auth: requires.auth,
        audit: requires['audit-log'].kind,
        testData: features.test_data,
        inMemory: features.in_memory_db
    }));
`;

const resolvedConfiguration = (environment) => JSON.parse(execFileSync(process.execPath, ['-e', PRINT_CONFIGURATION], {
    cwd: root,
    env: { ...process.env, NODE_ENV: environment },
    encoding: 'utf8'
}));

const build = (target, destination) => execFileSync(
    process.execPath,
    [cdsBin, 'build', '--production', '--for', target, '--dest', destination],
    { cwd: root, stdio: 'pipe' }
);

const listFiles = (directory) => (fs.existsSync(directory) ? fs.readdirSync(directory) : []);

const codeListFiles = async () => {
    const model = await cds.load([path.join(root, 'srv'), path.join(root, 'db')]);
    const files = new Set();
    for (const [name, definition] of Object.entries(model.definitions)) {
        if (definition.kind !== 'entity' || !name.startsWith('procurement.')) continue;
        if ((definition.includes || []).includes('sap.common.CodeList')) {
            const file = name.replace('procurement.', 'procurement-');
            files.add(`${file}.csv`);
            files.add(`${file}.texts.csv`);
        }
    }
    files.add('sap.common-Currencies.csv');
    return files;
};

describe('Resolved configuration per profile', () => {
    test('production uses XSUAA, SAP HANA and the SAP Audit Log service without any mocked user or local database setting', () => {
        const production = resolvedConfiguration('production');

        expect(production.auth.kind).toBe('xsuaa');
        expect(production.auth.users).toBeUndefined();
        expect(production.db.kind).toBe('hana');
        expect(production.db.credentials).toBeUndefined();
        expect(production.audit).toBe('audit-log-to-restv2');
        expect(production.testData).toBe(false);
        expect(production.inMemory).toBe(false);
    });

    test('development uses mocked users, an in-memory database and the console audit log', () => {
        const development = resolvedConfiguration('development');

        expect(development.auth.kind).toBe('mocked');
        expect(Object.keys(development.auth.users)).toEqual(expect.arrayContaining(['alice', 'bob', 'carol', 'admin']));
        expect(development.db).toMatchObject({ kind: 'sqlite', credentials: { url: ':memory:' } });
        expect(development.audit).toBe('audit-log-to-console');
        expect(development.testData).toBe(true);
    });
});

describe('Sample data separation', () => {
    test('db/data contains only code lists and the currency record', async () => {
        const allowed = await codeListFiles();
        const present = listFiles(path.join(root, 'db', 'data'));

        expect(present.length).toBeGreaterThan(0);
        for (const file of present) expect([file, allowed.has(file)]).toEqual([file, true]);
    });

    test('no db/csv folder exists, because production deploys it together with db/data', () => {
        expect(fs.existsSync(path.join(root, 'db', 'csv'))).toBe(false);
    });

    test('the sample records are kept in test/data for development and tests', () => {
        const present = listFiles(path.join(root, 'test', 'data'));
        const entities = ['Requisitions', 'RequisitionItems', 'ApprovalHistory', 'PurchaseOrders', 'PurchaseOrderItems',
            'BudgetCommitments', 'Departments', 'Vendors', 'CatalogItems', 'NumberRanges'];

        for (const entity of entities) expect(present).toContain(`procurement-${entity}.csv`);
    });
});

describe('Production build', () => {
    let directory;
    let database;
    let service;

    beforeAll(() => {
        directory = fs.mkdtempSync(path.join(os.tmpdir(), 'procurement-build-'));
        database = path.join(directory, 'db');
        service = path.join(directory, 'srv');
        build('hana', database);
        build('nodejs', service);
    }, 120000);

    afterAll(() => {
        fs.rmSync(directory, { recursive: true, force: true });
    });

    test('the database module deploys the code lists and none of the sample records', async () => {
        const allowed = await codeListFiles();
        const data = listFiles(path.join(database, 'src', 'gen', 'data'));
        const csv = data.filter((file) => file.endsWith('.csv'));

        expect(csv.length).toBeGreaterThan(0);
        for (const file of csv) expect([file, allowed.has(file)]).toEqual([file, true]);
        for (const file of data) {
            expect(file).not.toMatch(/Requisitions|Departments|Vendors|CatalogItems|PurchaseOrders|BudgetCommitments|NumberRanges|ApprovalHistory/);
        }
    });

    test('the database module creates the ledger, the number ranges and the persistent outbox tables', () => {
        const tables = listFiles(path.join(database, 'src', 'gen'));
        const required = ['procurement.BudgetCommitments', 'procurement.NumberRanges', 'procurement.Requisitions',
            'procurement.PurchaseOrders', 'cds.outbox.Messages'];

        for (const table of required) expect(tables).toContain(`${table}.hdbtable`);
    });

    test('the uniqueness guarantees are created as unique indexes on SAP HANA', () => {
        const generated = path.join(database, 'src', 'gen');
        const indexes = listFiles(generated).filter((file) => file.endsWith('.hdbindex')).sort();

        expect(indexes).toEqual([
            'procurement.BudgetCommitments.requisition.hdbindex',
            'procurement.PurchaseOrders.number.hdbindex',
            'procurement.PurchaseOrders.requisitionVendor.hdbindex',
            'procurement.Requisitions.number.hdbindex'
        ]);
        for (const file of indexes) expect(fs.readFileSync(path.join(generated, file), 'utf8')).toMatch(/^UNIQUE .*INDEX/);
    });

    test('the service module installs the SAP HANA driver, the XSUAA library and the audit log plugin', () => {
        const { dependencies } = JSON.parse(fs.readFileSync(path.join(service, 'package.json'), 'utf8'));

        for (const name of ['@sap/cds', '@sap/xssec', '@cap-js/hana', '@cap-js/audit-logging']) {
            expect(dependencies[name]).toBeDefined();
        }
        expect(fs.existsSync(path.join(service, 'package-lock.json'))).toBe(true);
    });

    test('the service module contains the handlers and the compiled model', () => {
        expect(listFiles(path.join(service, 'srv'))).toEqual(expect.arrayContaining(['csn.json', 'handlers', 'lib']));
    });
});
