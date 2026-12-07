const authorization = (credentials) => (credentials.token
    ? `Bearer ${credentials.token}`
    : `Basic ${Buffer.from(credentials.user).toString('base64')}`);

const literal = (value) => encodeURIComponent(`'${String(value).replace(/'/g, "''")}'`);

const cents = (value) => Math.round(Number(value) * 100);

const sameIdentity = (left, right) => (left.token || left.user) === (right.token || right.user);

const run = async ({ base, users, department, items, fetch = globalThis.fetch }) => {
    const results = [];
    const state = { items: [], created: null };

    const call = async (credentials, method, resource, body) => {
        const response = await fetch(`${base}${resource}`, {
            method,
            headers: { authorization: authorization(credentials), accept: 'application/json', 'content-type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined
        });
        const text = await response.text();
        let data = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch (error) {
            data = text;
        }
        return { status: response.status, data };
    };

    const expectStatus = (response, expected, label) => {
        const accepted = [].concat(expected);
        if (!accepted.includes(response.status)) {
            throw new Error(`${label}: expected status ${accepted.join(' or ')} but received ${response.status} ${JSON.stringify(response.data)}`);
        }
        return response.data;
    };

    const expectEqual = (actual, expected, label) => {
        if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)} but found ${JSON.stringify(actual)}`);
    };

    const step = async (name, action) => {
        const started = Date.now();
        try {
            const detail = await action();
            results.push({ name, ok: true, detail: detail || '', milliseconds: Date.now() - started });
        } catch (error) {
            results.push({ name, ok: false, detail: error.message, milliseconds: Date.now() - started });
        }
    };

    const requisitionPath = (id, active = true) => `/Requisitions(ID=${id},IsActiveEntity=${active})`;
    const action = (id, name) => `${requisitionPath(id)}/ProcurementService.${name}`;

    await step('requester and manager are different identities', async () => {
        if (sameIdentity(users.requester, users.manager)) {
            throw new Error('Segregation of duties forbids deciding on your own requisition, use two different users');
        }
    });

    await step('the service answers and its metadata is readable', async () => {
        expectStatus(await call(users.requester, 'GET', '/$metadata'), 200, 'metadata');
    });

    await step('the department exists with a manager and a budget', async () => {
        const data = expectStatus(await call(users.requester, 'GET', `/Departments(${literal(department)})`), 200, 'department');
        if (!data.manager) throw new Error('The department has no manager');
        state.department = data;
        return `${data.name}, budget ${data.annualBudget} ${data.currency_code}, committed ${data.committedAmount}`;
    });

    await step('the catalog items exist in the currency of the department', async () => {
        for (const [itemNumber, quantity] of items) {
            const data = expectStatus(await call(users.requester, 'GET',
                `/CatalogItems?$filter=itemNumber eq ${literal(itemNumber)}&$select=ID,unitPrice,currency_code,vendor_ID`), 200, itemNumber);
            if (data.value.length === 0) throw new Error(`Catalog item ${itemNumber} does not exist`);
            expectEqual(data.value[0].currency_code, state.department.currency_code, `${itemNumber} currency`);
            state.items.push({ ...data.value[0], itemNumber, quantity });
        }
        state.total = state.items.reduce((sum, item) => sum + cents(item.unitPrice) * item.quantity, 0);
        state.vendors = new Set(state.items.map((item) => item.vendor_ID));
        return `${state.items.length} items, expected total ${(state.total / 100).toFixed(2)}`;
    });

    await step('the requester creates a draft with items and saves it', async () => {
        const neededBy = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
        const draft = expectStatus(await call(users.requester, 'POST', '/Requisitions',
            { title: `Smoke test ${new Date().toISOString()}`, department_ID: department, neededBy }), 201, 'draft');
        state.id = draft.ID;

        for (const item of state.items) {
            const created = expectStatus(await call(users.requester, 'POST', `${requisitionPath(state.id, false)}/items`, {}), 201, 'item');
            expectStatus(await call(users.requester, 'PATCH', `${requisitionPath(state.id, false)}/items(ID=${created.ID},IsActiveEntity=false)`,
                { catalogItem_ID: item.ID, quantity: item.quantity }), 200, 'item data');
        }

        expectStatus(await call(users.requester, 'POST', `${requisitionPath(state.id, false)}/ProcurementService.draftActivate`, {}), [200, 201], 'activation');
        const active = expectStatus(await call(users.requester, 'GET', requisitionPath(state.id)), 200, 'requisition');
        if (!/^PR-\d{6}$/.test(active.number)) throw new Error(`Unexpected requisition number ${active.number}`);
        expectEqual(active.status_code, 'NEW', 'status');
        expectEqual(cents(active.totalAmount), state.total, 'total amount');
        state.created = active.number;
        return active.number;
    });

    await step('users without the manager role cannot approve', async () => {
        expectStatus(await call(users.requester, 'POST', action(state.id, 'approve'), {}), 403, 'approval by the requester');
        expectStatus(await call(users.buyer, 'POST', action(state.id, 'approve'), {}), 403, 'approval by the buyer');
    });

    await step('the manager cannot approve a requisition that was not submitted', async () => {
        expectStatus(await call(users.manager, 'POST', action(state.id, 'approve'), {}), 409, 'approval of a new requisition');
    });

    await step('the requester submits the requisition', async () => {
        const data = expectStatus(await call(users.requester, 'POST', action(state.id, 'submit'), {}), 200, 'submit');
        expectEqual(data.status_code, 'SUBMITTED', 'status');
    });

    await step('the department manager approves and the budget is committed', async () => {
        const before = cents(state.department.committedAmount);
        const data = expectStatus(await call(users.manager, 'POST', action(state.id, 'approve'), { comment: 'Smoke test' }), 200, 'approve');
        expectEqual(data.status_code, 'APPROVED', 'status');
        const after = expectStatus(await call(users.requester, 'GET', `/Departments(${literal(department)})`), 200, 'department');
        expectEqual(cents(after.committedAmount), before + state.total, 'committed amount');
        return `committed ${after.committedAmount}`;
    });

    await step('the buyer creates one purchase order per vendor', async () => {
        const data = expectStatus(await call(users.buyer, 'POST', action(state.id, 'createPurchaseOrders'), {}), 200, 'purchase orders');
        expectEqual(data.status_code, 'ORDERED', 'status');
        const orders = expectStatus(await call(users.buyer, 'GET',
            `/PurchaseOrders?$filter=requisition_ID eq ${state.id}&$expand=items`), 200, 'orders').value;
        expectEqual(orders.length, state.vendors.size, 'number of purchase orders');
        for (const order of orders) {
            if (!/^PO-\d{6}$/.test(order.number)) throw new Error(`Unexpected purchase order number ${order.number}`);
            expectEqual(order.currency_code, state.department.currency_code, 'order currency');
        }
        expectEqual(orders.reduce((sum, order) => sum + cents(order.totalAmount), 0), state.total, 'order total');
        return orders.map((order) => order.number).join(', ');
    });

    await step('a second order request is refused', async () => {
        expectStatus(await call(users.buyer, 'POST', action(state.id, 'createPurchaseOrders'), {}), 409, 'second order request');
    });

    await step('the approval history lists every transition in order', async () => {
        const data = expectStatus(await call(users.manager, 'GET',
            `/ApprovalHistory?$filter=requisition_ID eq ${state.id}&$orderby=createdAt`), 200, 'history');
        expectEqual(data.value.map((entry) => entry.action_code).join(','), 'SUBMIT,APPROVE,ORDER', 'history');
    });

    await step('the requester sees the purchase orders of their own requisition', async () => {
        const data = expectStatus(await call(users.requester, 'GET', `/PurchaseOrders?$filter=requisition_ID eq ${state.id}`), 200, 'orders');
        expectEqual(data.value.length, state.vendors.size, 'visible orders');
    });

    await step('the dashboard figures are available', async () => {
        const data = expectStatus(await call(users.requester, 'GET', '/DashboardKPIs'), 200, 'dashboard');
        if (!(data.value[0].total >= 1)) throw new Error('The dashboard shows no requisition');
        return `${data.value[0].total} requisitions`;
    });

    return { results, ok: results.every((entry) => entry.ok), requisition: state.created };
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

const parseItems = (text) => text.split(',').map((entry) => {
    const [itemNumber, quantity = '1'] = entry.split(':');
    return [itemNumber.trim(), Number(quantity)];
});

if (require.main === module) {
    const argv = process.argv.slice(2);
    (async () => {
        const base = (option(argv, 'url') || '').replace(/\/$/, '');
        if (!base) throw new Error('Provide --url with the OData base, for example https://<approuter>/odata/v4/procurement');
        const department = option(argv, 'department');
        if (!department) throw new Error('Provide --department with the key of a department that has a manager and a budget');
        const outcome = await run({
            base,
            department,
            items: parseItems(option(argv, 'items', 'MAT-1001:1,MAT-2001:1')),
            users: {
                requester: credentialsFrom(argv, 'requester'),
                manager: credentialsFrom(argv, 'manager'),
                buyer: credentialsFrom(argv, 'buyer')
            }
        });
        for (const entry of outcome.results) {
            process.stdout.write(`[${entry.ok ? 'PASS' : 'FAIL'}] ${entry.name}${entry.detail ? ` - ${entry.detail}` : ''}\n`);
        }
        process.stdout.write(`${outcome.ok ? 'All steps passed' : 'Some steps failed'}${outcome.requisition ? `; requisition ${outcome.requisition}` : ''}\n`);
        process.exit(outcome.ok ? 0 : 1);
    })().catch((error) => {
        process.stderr.write(`${error.message}\n`);
        process.exit(2);
    });
}

module.exports = { run };
