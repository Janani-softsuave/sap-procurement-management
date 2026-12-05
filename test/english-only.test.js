const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET } = server;
const { alice, bob, base } = api;

const root = path.join(__dirname, '..');
const read = (...segments) => fs.readFileSync(path.join(root, ...segments), 'utf8');

const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', 'gen', 'dist', 'resources', 'mta_archives', '.git'].includes(entry.name)) return [];
    const full = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
});

describe('English is the only language', () => {
    const files = walk(root).map((file) => path.relative(root, file).split(path.sep).join('/'));

    test('no translated property file or translated text table data exists', () => {
        const translated = files.filter((file) => /(_[a-z]{2}(_[A-Z]{2})?\.properties$)|(\.texts\.csv$)/.test(file));

        expect(translated).toEqual([]);
    });

    test('the project declares English as its only language', () => {
        const { cds: configuration } = JSON.parse(read('package.json'));

        expect(configuration.i18n.default_language).toBe('en');
        expect(configuration.i18n.languages).toEqual(['en']);
    });

    test('the dashboard has no language selector, language handling or start-up module', () => {
        const dashboard = (...segments) => read('app', 'dashboard', 'webapp', ...segments);

        expect(dashboard('view', 'Dashboard.view.xml')).not.toContain('languageSelect');
        expect(dashboard('controller', 'Dashboard.controller.js')).not.toMatch(/Localization|onLanguageChange|Accept-Language/);
        expect(dashboard('model', 'preferences.js')).not.toMatch(/language/i);
        expect(dashboard('index.html')).toContain('module:sap/ui/core/ComponentSupport');
        expect(fs.existsSync(path.join(root, 'app', 'dashboard', 'webapp', 'init.js'))).toBe(false);
    });

    test.each(['de', 'fr', 'es'])('a request for %s still answers in English', async (language) => {
        const { data } = await GET(`${base}/Requisitions?$select=number&$expand=status($select=name)`, { ...bob, headers: { 'Accept-Language': language } });

        expect(data.value.length).toBeGreaterThan(0);
        for (const row of data.value) expect(['New', 'Pending Approval', 'Approved', 'Rejected', 'Ordered', 'Cancelled']).toContain(row.status.name);
    });
});

describe('The service shows status and priority names through associations', () => {
    let metadata;

    beforeAll(async () => {
        metadata = (await GET(`${base}/$metadata`, alice)).data;
    });

    test('the flattened statusText and priorityText properties are gone', () => {
        expect(metadata).not.toMatch(/Name="statusText"/);
        expect(metadata).not.toMatch(/Name="priorityText"/);
        expect(metadata).not.toMatch(/Path="statusText"/);
        expect(metadata).not.toMatch(/Path="priorityText"/);
    });

    test('the displayed text of status and priority is taken from the association', () => {
        expect(metadata).toMatch(/Term="Common.Text" Path="status\/name"/);
        expect(metadata).toMatch(/Term="Common.Text" Path="priority\/name"/);
    });

    test('the history columns display the status name instead of the stored code', () => {
        expect(metadata).toMatch(/Term="Common.Text" Path="fromState\/name"/);
        expect(metadata).toMatch(/Term="Common.Text" Path="toState\/name"/);
        expect(metadata).toMatch(/<NavigationProperty Name="fromState"/);
        expect(metadata).toMatch(/<NavigationProperty Name="toState"/);
    });

    test('the status overview exposes the status association', () => {
        const overview = /<EntityType Name="RequisitionsByStatus">[\s\S]*?<\/EntityType>/.exec(metadata)[0];

        expect(overview).toMatch(/<NavigationProperty Name="status"/);
        expect(overview).toMatch(/<PropertyRef Name="status_code"\/>/);
    });
});

describe('The dashboard chips use the raw criticality number', () => {
    const view = fs.readFileSync(path.join(root, 'app', 'dashboard', 'webapp', 'view', 'Dashboard.view.xml'), 'utf8');

    test('the colour expression asks UI5 for the raw value instead of the formatted text', () => {
        const state = /state="\{= ([^"]*)\}"/.exec(view.slice(view.indexOf('text="{status/name}"')))[1];

        expect(state).not.toContain('${criticality}');
        expect(state.match(/\$\{path: 'criticality', targetType: 'any'\}/g)).toHaveLength(3);
    });
});

describe('The dashboard binds the status name', () => {
    const view = fs.readFileSync(path.join(root, 'app', 'dashboard', 'webapp', 'view', 'Dashboard.view.xml'), 'utf8');

    test('the status list reads the name through the association', () => {
        expect(view).toContain('text="{status/name}"');
        expect(view).not.toContain('statusText');
    });
});
