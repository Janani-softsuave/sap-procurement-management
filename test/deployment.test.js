const fs = require('fs');
const path = require('path');
const YAML = require('yaml');

const root = path.join(__dirname, '..');
const read = (...segments) => fs.readFileSync(path.join(root, ...segments), 'utf8');
const readJson = (...segments) => JSON.parse(read(...segments));

const mta = YAML.parse(read('mta.yaml'));
const rootPackage = readJson('package.json');
const modules = Object.fromEntries(mta.modules.map((module) => [module.name, module]));
const resources = Object.fromEntries(mta.resources.map((resource) => [resource.name, resource]));
const provided = new Set(mta.modules.flatMap((module) => (module.provides || []).map((entry) => entry.name)));

const htmlModules = mta.modules.filter((module) => module.type === 'html5');
const appFolders = htmlModules.map((module) => module.path);

const names = (entries) => (entries || []).map((entry) => entry.name);

describe('MTA descriptor', () => {
    test('every required dependency is a resource or provided by a module', () => {
        for (const module of mta.modules) {
            for (const required of names(module.requires)) {
                expect([module.name, required, Boolean(resources[required]) || provided.has(required)]).toEqual([module.name, required, true]);
            }
        }
        for (const resource of mta.resources) {
            for (const required of names(resource.requires)) {
                expect([resource.name, provided.has(required)]).toEqual([resource.name, true]);
            }
        }
    });

    test('the service is bound to authentication, database and audit log', () => {
        expect(names(modules['procurement-srv'].requires).sort())
            .toEqual(['procurement-auditlog', 'procurement-auth', 'procurement-db']);
        expect(resources['procurement-auth'].parameters.service).toBe('xsuaa');
        expect(resources['procurement-db'].parameters.service).toBe('hana');
        expect(resources['procurement-auditlog'].parameters.service).toBe('auditlog');
    });

    test('the service publishes its URL and has an HTTP readiness check on an existing endpoint', () => {
        const service = modules['procurement-srv'];
        expect(service.provides.find((entry) => entry.name === 'srv-api').properties['srv-url']).toBe('${default-url}');
        expect(service.parameters['readiness-health-check-type']).toBe('http');
        expect(service.parameters['readiness-health-check-http-endpoint']).toBe('/health');
    });

    test('the approuter reaches the service through the srv-api destination and forwards the token', () => {
        const router = modules['procurement-approuter'];
        expect(router.type).toBe('approuter.nodejs');
        expect(router.path).toBe('app/router');

        const destination = router.requires.find((entry) => entry.name === 'srv-api');
        expect(destination.group).toBe('destinations');
        expect(destination.properties).toEqual({ name: 'srv-api', url: '~{srv-url}', forwardAuthToken: true });
        expect(names(router.requires)).toEqual(expect.arrayContaining(['procurement-auth', 'procurement-html5-runtime']));
    });

    test('the XSUAA redirect URIs follow the approuter domain', () => {
        const router = modules['procurement-approuter'];
        const exposed = router.provides.find((entry) => entry.name === 'app-api');
        expect(Object.keys(exposed.properties)).toEqual(expect.arrayContaining(['app-protocol', 'app-uri']));

        const auth = resources['procurement-auth'];
        expect(names(auth.requires)).toContain('app-api');
        expect(auth.parameters.config['oauth2-configuration']['redirect-uris']).toEqual(['https://*~{app-api/app-uri}/**']);
        expect(fs.existsSync(path.join(root, auth.parameters.path))).toBe(true);
    });

    test('the HTML5 application repository has a host for deployment and a runtime for the approuter', () => {
        expect(resources['procurement-repo-host'].parameters).toMatchObject({ service: 'html5-apps-repo', 'service-plan': 'app-host' });
        expect(resources['procurement-html5-runtime'].parameters).toMatchObject({ service: 'html5-apps-repo', 'service-plan': 'app-runtime' });

        const content = modules['procurement-app-content'];
        const host = content.requires.find((entry) => entry.name === 'procurement-repo-host');
        expect(host.parameters['content-target']).toBe(true);
        expect(host.parameters.config.HTML5Runtime_enabled).toBe(true);
    });

    test('every HTML5 module is packaged into the content deployer under the name its manifest implies', () => {
        const artifacts = modules['procurement-app-content']['build-parameters'].requires;
        expect(artifacts.map((entry) => entry.name).sort()).toEqual(htmlModules.map((module) => module.name).sort());

        for (const module of htmlModules) {
            const manifest = readJson(module.path, 'webapp', 'manifest.json');
            const archive = manifest['sap.app'].id.replace(/\./g, '');
            const ui5 = YAML.parse(read(module.path, 'ui5.yaml'));
            const zipper = ui5.builder.customTasks.find((task) => task.name === 'ui5-task-zipper');

            expect([module.name, zipper.configuration.archiveName]).toEqual([module.name, archive]);
            const artifact = artifacts.find((entry) => entry.name === module.name);
            expect([module.name, artifact.artifacts]).toEqual([module.name, [`${archive}.zip`]]);
        }
    });

    test('modules built with npm ci have a lockfile', () => {
        for (const folder of ['.', 'app/router', ...appFolders]) {
            expect([folder, fs.existsSync(path.join(root, folder, 'package-lock.json'))]).toEqual([folder, true]);
        }
    });
});

describe('Approuter and application routes', () => {
    const routerConfig = readJson('app', 'router', 'xs-app.json');
    const configs = [
        ['approuter', routerConfig],
        ...appFolders.map((folder) => [folder, readJson(folder, 'xs-app.json')])
    ];
    const destinationNames = modules['procurement-approuter'].requires
        .filter((entry) => entry.group === 'destinations')
        .map((entry) => entry.properties.name);

    test.each(configs)('%s routes the OData service to a known destination before the catch-all route', (_, config) => {
        const odata = config.routes.findIndex((route) => route.destination === 'srv-api');
        const catchAll = config.routes.findIndex((route) => route.source === '^(.*)$');

        expect(odata).toBeGreaterThanOrEqual(0);
        expect(catchAll).toBeGreaterThan(odata);
        expect(destinationNames).toContain(config.routes[odata].destination);
        expect(config.routes[odata].source).toBe('^/?odata/(.*)$');
        expect(config.routes[odata].target).toBe('/odata/$1');
        expect(config.routes[odata].csrfProtection).toBe(true);
    });

    test.each(configs)('%s authenticates every route with XSUAA', (_, config) => {
        expect(config.authenticationMethod).toBe('route');
        for (const route of config.routes) expect(route.authenticationType).toBe('xsuaa');
        expect(config.routes.at(-1).service).toBe('html5-apps-repo-rt');
    });

    test('the OData path used by the applications is the one the routes forward', () => {
        for (const folder of appFolders) {
            const manifest = readJson(folder, 'webapp', 'manifest.json');
            const uri = manifest['sap.app'].dataSources.mainService.uri;
            expect(uri).toMatch(new RegExp(routerConfig.routes[0].source));
        }
    });

    test('the welcome file points to an application that is deployed', () => {
        const welcome = routerConfig.welcomeFile.split('/')[1];
        const archives = appFolders.map((folder) => readJson(folder, 'webapp', 'manifest.json')['sap.app'].id.replace(/\./g, ''));
        expect(archives).toContain(welcome);
    });

    test('the approuter package starts the SAP approuter and states the supported Node.js versions', () => {
        const router = readJson('app', 'router', 'package.json');
        expect(router.dependencies['@sap/approuter']).toBeDefined();
        expect(router.scripts.start).toBe('node node_modules/@sap/approuter/approuter.js');
        expect(router.engines.node).toBeDefined();
    });
});

describe('Production runtime dependencies', () => {
    test.each(['@sap/cds', '@sap/xssec', '@cap-js/hana', '@cap-js/audit-logging'])('%s is a runtime dependency', (name) => {
        expect(rootPackage.dependencies[name]).toBeDefined();
    });

    test('the development database driver is not shipped', () => {
        expect(rootPackage.dependencies['@cap-js/sqlite']).toBeUndefined();
        expect(rootPackage.devDependencies['@cap-js/sqlite']).toBeDefined();
    });

    test('production uses XSUAA and SAP HANA while development keeps mocked users', () => {
        const requires = rootPackage.cds.requires;
        expect(requires.auth['[production]'].kind).toBe('xsuaa');
        expect(requires.db['[production]'].kind).toBe('hana');
        expect(requires.auth['[development]'].kind).toBe('mocked');
        expect(requires.db['[development]'].kind).toBe('sqlite');
    });
});

describe('CI workflow', () => {
    const workflow = YAML.parse(read('.github', 'workflows', 'ci.yml'));
    const commands = (job) => job.steps.map((step) => step.run).filter(Boolean);
    const nodeVersions = (job) => job.steps
        .filter((step) => step.uses && step.uses.startsWith('actions/setup-node'))
        .map((step) => String(step.with['node-version']));

    test('runs on pushes to the main branches and on pull requests', () => {
        expect(workflow.on.push.branches).toEqual(['main', 'develop']);
        expect(workflow.on).toHaveProperty('pull_request');
    });

    test('the backend job runs the tests and the production CDS build from a clean install', () => {
        const run = commands(workflow.jobs.backend);
        expect(run).toEqual(expect.arrayContaining(['npm ci', 'npm test', 'npx cds build --production']));
    });

    test('the frontend job lints and builds every application that the MTA deploys', () => {
        const job = workflow.jobs.frontend;
        const deployed = htmlModules.map((module) => path.basename(module.path)).sort();

        expect([...job.strategy.matrix.app].sort()).toEqual(deployed);
        expect(commands(job)).toEqual(expect.arrayContaining(['npm ci', 'npm run lint', 'npm run build']));
        for (const folder of appFolders) {
            const scripts = readJson(folder, 'package.json').scripts;
            expect([folder, scripts.lint]).toEqual([folder, 'ui5lint']);
            expect(scripts.build).toBeDefined();
        }
    });

    test('the MTA build runs only after backend and frontend checks succeed', () => {
        const job = workflow.jobs.mta;
        expect([...job.needs].sort()).toEqual(['backend', 'frontend']);
        expect(commands(job).some((command) => command.startsWith('mbt build'))).toBe(true);
    });

    test('the MTA job fails when the build tool is missing or no archive is produced', () => {
        const job = workflow.jobs.mta;
        const run = commands(job);
        const upload = job.steps.find((step) => step.uses && step.uses.startsWith('actions/upload-artifact'));

        expect(run).toContain('mbt --version');
        expect(run.indexOf('mbt --version')).toBeLessThan(run.findIndex((command) => command.startsWith('mbt build')));
        expect(upload.with['if-no-files-found']).toBe('error');
    });

    test('every job uses a Node.js version supported by the approuter', () => {
        const supported = readJson('app', 'router', 'package.json').engines.node;
        for (const job of Object.values(workflow.jobs)) {
            for (const version of nodeVersions(job)) expect(supported).toContain(`^${version}`);
        }
    });

    test('every job has a timeout', () => {
        for (const job of Object.values(workflow.jobs)) {
            expect(job['timeout-minutes']).toBeGreaterThan(0);
            expect(job['timeout-minutes']).toBeLessThanOrEqual(30);
        }
    });

    test('actions are pinned to a major version', () => {
        for (const job of Object.values(workflow.jobs)) {
            for (const step of job.steps.filter((entry) => entry.uses)) expect(step.uses).toMatch(/@v\d+$/);
        }
    });
});
