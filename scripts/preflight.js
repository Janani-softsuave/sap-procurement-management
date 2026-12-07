const { spawnSync } = require('child_process');

const SERVICES = [
    { offering: 'xsuaa', plans: ['application'], purpose: 'authentication and authorization', variants: ['full', 'trial'] },
    { offering: 'hana', plans: ['hdi-shared'], purpose: 'SAP HANA database container', variants: ['full', 'trial'] },
    { offering: 'html5-apps-repo', plans: ['app-host', 'app-runtime'], purpose: 'storage and delivery of the user interfaces', variants: ['full', 'trial'] },
    { offering: 'auditlog', plans: ['premium'], purpose: 'SAP Audit Log service', variants: ['full'] }
];

const EXISTING_APPLICATIONS = ['procurement-srv', 'procurement-approuter', 'procurement-db-deployer'];
const EXISTING_SERVICES = ['procurement-auth', 'procurement-db', 'procurement-repo-host', 'procurement-html5-runtime', 'procurement-auditlog'];

const MINIMUM_NODE = 22;

const outcome = (name, status, detail, fix) => ({ name, status, detail, fix });

const systemRunner = (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8', shell: process.platform === 'win32' });
    return { status: result.error ? null : result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
};

const firstLine = (text) => text.split(/\r?\n/).find((line) => line.trim() !== '') || '';

const checkNode = (nodeVersion) => {
    const major = Number(nodeVersion.split('.')[0]);
    return major >= MINIMUM_NODE
        ? outcome('Node.js', 'pass', `version ${nodeVersion}`)
        : outcome('Node.js', 'warn', `version ${nodeVersion}, version ${MINIMUM_NODE} or higher is expected`, `Install Node.js ${MINIMUM_NODE} or ${MINIMUM_NODE + 2} from https://nodejs.org`);
};

const checkCf = (run) => {
    const result = run('cf', ['version']);
    return result.status === 0 && /cf version/i.test(result.stdout)
        ? outcome('Cloud Foundry CLI', 'pass', firstLine(result.stdout))
        : outcome('Cloud Foundry CLI', 'fail', 'cf is not installed or not on the PATH',
            'Install the Cloud Foundry CLI version 8 from https://docs.cloudfoundry.org/cf-cli/install-go-cli.html');
};

const checkMultiapps = (run) => {
    const result = run('cf', ['plugins']);
    return result.status === 0 && /multiapps/i.test(result.stdout)
        ? outcome('cf multiapps plugin', 'pass', 'installed')
        : outcome('cf multiapps plugin', 'fail', 'the plugin that provides "cf deploy" is not installed',
            'cf install-plugin multiapps -f (if the plugin is not found, first run cf add-plugin-repo CF-Community https://plugins.cloudfoundry.org)');
};

const checkMbt = (run) => {
    const result = run('mbt', ['--version']);
    return result.status === 0 && /Cloud MTA Build Tool/i.test(result.stdout)
        ? outcome('Cloud MTA Build Tool', 'pass', firstLine(result.stdout))
        : outcome('Cloud MTA Build Tool', 'fail', 'mbt is not installed or prints nothing (a missing binary exits silently)',
            'npm install --global mbt, then check that "mbt --version" prints a version');
};

const checkMake = (run) => {
    const result = run('make', ['--version']);
    return result.status === 0 && /GNU Make/i.test(result.stdout)
        ? outcome('GNU make', 'pass', firstLine(result.stdout))
        : outcome('GNU make', 'fail', 'make is not installed; "mbt build" runs through it',
            'Linux and macOS: install make with the system package manager. Windows: install GNU make, or run the CI workflow, or execute the steps listed in the README');
};

const parseTarget = (text) => {
    const read = (label) => (new RegExp(`^${label}:\\s*(.+)$`, 'mi').exec(text) || [])[1];
    return { api: read('API endpoint'), org: read('org'), space: read('space') };
};

const checkTarget = (run) => {
    const result = run('cf', ['target']);
    const target = parseTarget(result.stdout);
    if (result.status === 0 && target.org && target.space) {
        return { check: outcome('Cloud Foundry login and target', 'pass', `${target.api}, org ${target.org}, space ${target.space}`), target };
    }
    return {
        check: outcome('Cloud Foundry login and target', 'fail', 'not logged in or no org and space targeted',
            'cf login -a https://api.cf.<region>.hana.ondemand.com --sso, then cf target -o <org> -s <space>'),
        target: null
    };
};

const checkService = (run, service) => {
    const label = `Service ${service.offering} (${service.plans.join(', ')})`;
    const result = run('cf', ['marketplace', '-e', service.offering]);
    const text = `${result.stdout}\n${result.stderr}`;
    if (result.status !== 0 || /not found|could not find/i.test(text)) {
        return outcome(label, 'fail', `${service.offering} is not available in this space (${service.purpose})`,
            'Add the entitlement to the subaccount in the BTP cockpit (Entitlements, Configure Entitlements, Add Service Plans) and assign it to the space');
    }
    const missing = service.plans.filter((plan) => !new RegExp(`^\\s*${plan}\\s`, 'm').test(result.stdout));
    return missing.length === 0
        ? outcome(label, 'pass', `plans available: ${service.plans.join(', ')}`)
        : outcome(label, 'fail', `plan not available: ${missing.join(', ')}`,
            'Add the missing service plan to the subaccount entitlements and assign it to the space; for auditlog use the trial descriptor if no plan can be entitled');
};

const checkExisting = (run) => {
    const apps = run('cf', ['apps']).stdout;
    const services = run('cf', ['services']).stdout;
    const found = [
        ...EXISTING_APPLICATIONS.filter((name) => new RegExp(`^${name}\\s`, 'm').test(apps)),
        ...EXISTING_SERVICES.filter((name) => new RegExp(`^${name}\\s`, 'm').test(services))
    ];
    return found.length === 0
        ? outcome('Earlier deployment', 'info', 'nothing with the names of this application exists yet')
        : outcome('Earlier deployment', 'info', `found ${found.join(', ')}; the next deployment is an update`);
};

const hanaMapping = () => outcome('SAP HANA Cloud instance', 'unknown',
    'the Cloud Foundry CLI cannot show whether an instance is running and mapped to this space',
    'In SAP HANA Cloud Central check that an instance is RUNNING and mapped to the target org and space. Trial instances stop every night and must be started again');

const quotaNote = () => outcome('Memory', 'info', 'the application needs about 768 MB (service 512 MB, approuter 256 MB) plus a temporary 256 MB during the database deployment');

const preflight = ({ run = systemRunner, variant = 'trial', nodeVersion = process.versions.node } = {}) => {
    const results = [checkNode(nodeVersion), checkCf(run), checkMultiapps(run), checkMbt(run), checkMake(run)];
    const { check, target } = checkTarget(run);
    results.push(check);

    for (const service of SERVICES) {
        if (!service.variants.includes(variant)) {
            results.push(outcome(`Service ${service.offering}`, 'skip', `not used by the ${variant} descriptor`));
        } else if (target) {
            results.push(checkService(run, service));
        } else {
            results.push(outcome(`Service ${service.offering} (${service.plans.join(', ')})`, 'unknown', 'not checked, requires a Cloud Foundry login'));
        }
    }

    results.push(hanaMapping());
    if (target) results.push(checkExisting(run));
    results.push(quotaNote());
    return results;
};

const LABELS = { pass: 'PASS', fail: 'FAIL', warn: 'WARN', unknown: 'UNKNOWN', skip: 'SKIP', info: 'INFO' };

const render = (results) => results.map((entry) => {
    const lines = [`[${LABELS[entry.status]}] ${entry.name}${entry.detail ? ` - ${entry.detail}` : ''}`];
    if (entry.fix && entry.status !== 'pass') lines.push(`       To resolve: ${entry.fix}`);
    return lines.join('\n');
}).join('\n');

const exitCode = (results) => (results.some((entry) => entry.status === 'fail') ? 1 : 0);

const variantFrom = (argv) => {
    const index = argv.indexOf('--variant');
    return index >= 0 ? argv[index + 1] : 'trial';
};

if (require.main === module) {
    const variant = variantFrom(process.argv.slice(2));
    if (!['trial', 'full'].includes(variant)) {
        process.stderr.write('The variant must be trial or full\n');
        process.exit(2);
    }
    const results = preflight({ variant });
    process.stdout.write(`Preflight for the ${variant} descriptor\n${render(results)}\n`);
    process.exit(exitCode(results));
}

module.exports = { preflight, render, exitCode, parseTarget, SERVICES };
