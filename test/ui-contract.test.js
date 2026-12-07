const cds = require('@sap/cds');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const server = cds.test(__dirname + '/..');
const api = require('./support/api')(server);

const { GET } = server;
const { alice, base } = api;

const root = path.join(__dirname, '..');
const app = (...segments) => fs.readFileSync(path.join(root, 'app', ...segments), 'utf8');

const ACTIONS = ['submit', 'approve', 'rejectRequisition', 'cancel', 'createPurchaseOrders'];

const loadModule = (file) => {
    let exported;
    const sandbox = { sap: { ui: { define: (dependencies, factory) => { exported = factory(); } } } };
    vm.runInNewContext(fs.readFileSync(file, 'utf8'), sandbox);
    return exported;
};

describe('Screen updates after workflow actions', () => {
    let metadata;

    beforeAll(async () => {
        metadata = (await GET(`${base}/$metadata`, alice)).data;
    });

    const annotationsOf = (target) => new RegExp(`<Annotations Target="${target.replace(/[()]/g, '\\$&')}">([\\s\\S]*?)</Annotations>`).exec(metadata)[1];

    test('the actions are bound through a parameter called in, which the side effects must use', () => {
        for (const action of ACTIONS) {
            expect(metadata).toMatch(new RegExp(`<Action Name="${action}" IsBound="true"[^>]*>\\s*<Parameter Name="in"`));
        }
    });

    test.each(ACTIONS)('%s refreshes the requisition, its approval history and its purchase orders', (action) => {
        const block = annotationsOf(`ProcurementService.${action}(ProcurementService.Requisitions)`);

        expect(block).toContain('Term="Common.SideEffects"');
        expect(block).toContain('<NavigationPropertyPath>in</NavigationPropertyPath>');
        expect(block).toContain('<NavigationPropertyPath>in/approvals</NavigationPropertyPath>');
        expect(block).toContain('<NavigationPropertyPath>in/purchaseOrders</NavigationPropertyPath>');
        expect(block).not.toContain('_it');
    });

    const sideEffect = (block, qualifier) => new RegExp(`Qualifier="${qualifier}">([^]*?)</Annotation>`).exec(block)[1];
    const targets = (effect) => [...effect.matchAll(/<(?:PropertyPath|String)>([^<]*)<\/(?:PropertyPath|String)>/g)].map((match) => match[1]);

    test('choosing a catalog item refreshes the item data and the requisition total', () => {
        const effect = sideEffect(annotationsOf('ProcurementService.RequisitionItems'), 'CatalogItem');

        expect(targets(effect)).toEqual(expect.arrayContaining(['catalogItem_ID', 'description', 'category_code', 'unit', 'unitPrice', 'netAmount', 'vendor_ID', 'requisition/totalAmount']));
    });

    test('changing quantity or price refreshes the requisition total', () => {
        const effect = sideEffect(annotationsOf('ProcurementService.RequisitionItems'), 'Amounts');

        expect(targets(effect)).toEqual(expect.arrayContaining(['quantity', 'unitPrice', 'requisition/totalAmount']));
    });

    test('choosing a department refreshes the currency, and adding or removing items refreshes the total', () => {
        const requisitions = annotationsOf('ProcurementService.Requisitions');

        expect(targets(sideEffect(requisitions, 'Department'))).toEqual(expect.arrayContaining(['department_ID', 'currency_code']));
        expect(targets(sideEffect(requisitions, 'Items'))).toContain('totalAmount');
    });
});

describe('The requisitions list', () => {
    const manifest = JSON.parse(app('requisitions', 'webapp', 'manifest.json'));
    const list = manifest['sap.ui5'].routing.targets.RequisitionsList.options.settings;

    test('applies filter changes immediately without a Go button', () => {
        expect(list.liveMode).toBe(true);
    });

    test('keeps the status columns of the approval history at a fixed width so they stay visible', () => {
        const annotations = app('requisitions', 'annotations.cds');

        expect(annotations.match(/width : '9rem'/g)).toHaveLength(2);
        expect(annotations).toContain('HTML5.CssDefaultsType');
    });
});

describe('Dashboard navigation', () => {
    const navigation = loadModule(path.join(root, 'app', 'dashboard', 'webapp', 'model', 'navigation.js'));

    test.each([
        ['/dashboard/webapp/index.html', '/requisitions/webapp/index.html'],
        ['/procurementdashboard/index.html', '/procurementrequisitions/index.html'],
        ['/approuter/procurementdashboard/index.html', '/approuter/procurementrequisitions/index.html']
    ])('%s opens %s', (from, to) => {
        expect(navigation.requisitionsUrl(from)).toBe(to);
    });

    test('inside a launchpad, where the page is neither, the semantic navigation is used', () => {
        expect(navigation.requisitionsUrl('/cp.portal/site')).toBeNull();
    });

    test('the deployed paths match the application ids of the two apps', () => {
        const id = (name) => JSON.parse(app(name, 'webapp', 'manifest.json'))['sap.app'].id.replace(/\./g, '');
        const deployed = navigation.requisitionsUrl(`/${id('dashboard')}/index.html`);

        expect(deployed).toBe(`/${id('requisitions')}/index.html`);
    });

    test('the tiles and the button both use the navigation module', () => {
        const controller = app('dashboard', 'webapp', 'controller', 'Dashboard.controller.js');
        const view = app('dashboard', 'webapp', 'view', 'Dashboard.view.xml');

        expect(controller).toContain('navigation.requisitionsUrl(window.location.pathname, filters)');
        expect(controller).toContain('window.location.assign(target)');
        expect((view.match(/press="\.onOpenRequisitions"/g) || []).length).toBeGreaterThanOrEqual(7);
    });
});

describe('Dashboard controls stay readable in every theme', () => {
    const css = app('dashboard', 'webapp', 'css', 'style.css');
    const control = /\.procControl \{([^}]*)\}/.exec(css)[1];

    test('the theme selector takes its colours from the theme instead of a fixed white', () => {
        expect(control).toContain('var(--sapField_Background)');
        expect(control).toContain('var(--sapField_TextColor)');
        expect(control).not.toMatch(/rgba?\(255/);
    });
});

describe('Dashboard amounts are shown in Indian rupees', () => {
    const view = app('dashboard', 'webapp', 'view', 'Dashboard.view.xml');
    const formatter = loadModule(path.join(root, 'app', 'dashboard', 'webapp', 'model', 'formatter.js'));

    test('no binding uses another currency', () => {
        expect(view).not.toContain('EUR');
        expect((view.match(/\{value: 'INR'\}/g) || []).length).toBe(3);
    });

    test('amounts carry the rupee symbol and Indian digit grouping', () => {
        expect(formatter.amount(180000, 'INR')).toBe('₹1,80,000');
        expect(formatter.compactAmount(4380, 'INR')).toBe('₹4.4K');
    });

    test('the committed value tile does not cut off its unit', () => {
        const tile = /<NumericContent[^>]*compactAmount[^>]*>/.exec(view.replace(/\s+/g, ' '))[0];

        expect(tile).toContain('truncateValueTo=');
    });
});

describe('Dashboard items open the matching requisitions', () => {
    const navigation = loadModule(path.join(root, 'app', 'dashboard', 'webapp', 'model', 'navigation.js'));
    const view = app('dashboard', 'webapp', 'view', 'Dashboard.view.xml').replace(/\s+/g, ' ');

    test('a status filter is added to the requisitions address', () => {
        expect(navigation.requisitionsUrl('/dashboard/webapp/index.html', { status_code: 'SUBMITTED' })).toBe('/requisitions/webapp/index.html?status_code=SUBMITTED');
        expect(navigation.requisitionsUrl('/procurementdashboard/index.html', { department_ID: 'OPS' })).toBe('/procurementrequisitions/index.html?department_ID=OPS');
    });

    test('only known filters are passed on and values are encoded', () => {
        expect(navigation.requisitionsUrl('/dashboard/webapp/index.html', { status_code: 'A B', other: 'x' })).toBe('/requisitions/webapp/index.html?status_code=A%20B');
        expect(navigation.requisitionsUrl('/dashboard/webapp/index.html', {})).toBe('/requisitions/webapp/index.html');
    });

    test('inside a launchpad the filters travel with the semantic hash', () => {
        expect(navigation.semanticHash({ status_code: 'APPROVED' })).toBe('#Requisition-manage?status_code=APPROVED');
        expect(navigation.semanticHash({})).toBe('#Requisition-manage');
    });

    test.each([['Pending', 'SUBMITTED'], ['Approved', 'APPROVED'], ['Ordered', 'ORDERED'], ['Rejected', 'REJECTED']])('the %s tile opens the %s requisitions', (tile, code) => {
        const match = new RegExp(`<GenericTile class="procTile procTile${tile}".*?<customData><core:CustomData key="status_code" value="${code}" />`).exec(view);

        expect(match).not.toBeNull();
        expect(match[0]).not.toContain('</GenericTile>');
    });

    test('the status rows and the department rows are clickable and open their own requisitions', () => {
        expect((view.match(/<CustomListItem class="procListItem" type="Active" press="\.onOpenRequisitions">/g) || []).length).toBe(2);
        expect(view).toContain('<core:CustomData key="department" value="true" />');
    });

    test('the requisitions list applies the filters it is opened with', () => {
        const manifest = JSON.parse(app('requisitions', 'webapp', 'manifest.json'));
        const extension = manifest['sap.ui5'].extends.extensions['sap.ui.controllerExtensions']['sap.fe.templates.ListReport.ListReportController'];
        const code = app('requisitions', 'webapp', 'ext', 'controller', 'ListReportExt.controller.js');

        expect(extension.controllerName).toBe('procurement.requisitions.ext.controller.ListReportExt');
        expect(code).toContain('setFilterValues');
        expect(code).toContain('"status_code", "department_ID"');
    });
});
