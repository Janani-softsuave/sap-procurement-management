const fs = require('fs');
const path = require('path');

const PLACEHOLDER = 'REPLACE_WITH_MANAGER_LOGIN';

const literal = (value) => encodeURIComponent(`'${String(value).replace(/'/g, "''")}'`);

const authorization = (credentials) => (credentials.token
    ? `Bearer ${credentials.token}`
    : `Basic ${Buffer.from(credentials.user).toString('base64')}`);

const validate = (data) => {
    const problems = [];
    const missing = (entry, fields, label) => fields
        .filter((field) => entry[field] === undefined || entry[field] === null || entry[field] === '')
        .forEach((field) => problems.push(`${label}: field ${field} is missing`));

    for (const key of ['departments', 'vendors', 'catalogItems']) {
        if (!Array.isArray(data[key])) problems.push(`${key} must be a list`);
    }
    if (problems.length > 0) return problems;

    const vendorNumbers = new Set(data.vendors.map((vendor) => vendor.vendorNumber));
    const currencies = new Set(data.departments.map((department) => department.currency_code));

    for (const department of data.departments) {
        const label = `Department ${department.ID}`;
        missing(department, ['ID', 'name', 'manager', 'annualBudget', 'currency_code'], label);
        if (department.manager === PLACEHOLDER) problems.push(`${label}: replace the manager with the login name of the manager (the user_name of the identity provider)`);
    }
    for (const vendor of data.vendors) missing(vendor, ['vendorNumber', 'name'], `Vendor ${vendor.vendorNumber}`);
    for (const item of data.catalogItems) {
        const label = `Catalog item ${item.itemNumber}`;
        missing(item, ['itemNumber', 'description', 'unitPrice', 'currency_code', 'vendor'], label);
        if (item.vendor && !vendorNumbers.has(item.vendor)) problems.push(`${label}: vendor ${item.vendor} is not part of the file`);
        if (item.currency_code && !currencies.has(item.currency_code)) problems.push(`${label}: no department uses the currency ${item.currency_code}`);
    }
    return problems;
};

const load = async ({ base, data, admin, procurement, fetch = globalThis.fetch }) => {
    const problems = validate(data);
    if (problems.length > 0) throw new Error(`The master data is not valid:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);

    const call = async (credentials, method, resource, body) => {
        const response = await fetch(`${base}${resource}`, {
            method,
            headers: { authorization: authorization(credentials), accept: 'application/json', 'content-type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined
        });
        const text = await response.text();
        return { status: response.status, data: text ? JSON.parse(text) : null };
    };

    const ensure = async (credentials, entity, filter, record, summary, label) => {
        const found = await call(credentials, 'GET', `/${entity}?$filter=${filter}&$select=ID`);
        if (found.status !== 200) throw new Error(`${label}: lookup failed with status ${found.status} ${JSON.stringify(found.data)}`);
        if (found.data.value.length > 0) {
            summary.existing.push(label);
            return found.data.value[0].ID;
        }
        const created = await call(credentials, 'POST', `/${entity}`, record);
        if (created.status !== 201) throw new Error(`${label}: creation failed with status ${created.status} ${JSON.stringify(created.data)}`);
        summary.created.push(label);
        return created.data.ID;
    };

    const summary = {
        departments: { created: [], existing: [] },
        vendors: { created: [], existing: [] },
        catalogItems: { created: [], existing: [] }
    };

    for (const department of data.departments) {
        await ensure(admin, 'Departments', `ID eq ${literal(department.ID)}`, department, summary.departments, department.ID);
    }

    const vendorIds = {};
    for (const vendor of data.vendors) {
        vendorIds[vendor.vendorNumber] = await ensure(procurement, 'Vendors', `vendorNumber eq ${literal(vendor.vendorNumber)}`,
            vendor, summary.vendors, vendor.vendorNumber);
    }

    for (const { vendor, ...item } of data.catalogItems) {
        await ensure(procurement, 'CatalogItems', `itemNumber eq ${literal(item.itemNumber)}`,
            { ...item, vendor_ID: vendorIds[vendor] }, summary.catalogItems, item.itemNumber);
    }

    return summary;
};

const option = (argv, name, fallback) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : fallback;
};

const credentialsFrom = (argv, role) => {
    const token = option(argv, `${role}-token`, process.env[`${role.toUpperCase()}_TOKEN`]);
    const user = option(argv, `${role}-user`, process.env[`${role.toUpperCase()}_USER`]);
    if (!token && !user) throw new Error(`Provide --${role}-token (or ${role.toUpperCase()}_TOKEN), or --${role}-user name:password for a local system`);
    return token ? { token } : { user };
};

if (require.main === module) {
    const argv = process.argv.slice(2);
    const base = (option(argv, 'url') || '').replace(/\/$/, '');
    const file = option(argv, 'file', path.join(__dirname, 'master-data.example.json'));
    (async () => {
        if (!base) throw new Error('Provide --url with the OData base, for example https://<approuter>/odata/v4/procurement');
        const summary = await load({
            base,
            data: JSON.parse(fs.readFileSync(file, 'utf8')),
            admin: credentialsFrom(argv, 'admin'),
            procurement: credentialsFrom(argv, 'procurement')
        });
        for (const [entity, result] of Object.entries(summary)) {
            process.stdout.write(`${entity}: ${result.created.length} created (${result.created.join(', ') || '-'}), ${result.existing.length} already present\n`);
        }
    })().catch((error) => {
        process.stderr.write(`${error.message}\n`);
        process.exit(1);
    });
}

module.exports = { load, validate, PLACEHOLDER };
