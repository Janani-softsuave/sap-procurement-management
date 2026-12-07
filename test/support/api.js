module.exports = ({ GET, POST, PATCH, axios }) => {
    axios.defaults.validateStatus = () => true;

    const base = '/odata/v4/procurement';
    const login = (name) => ({ auth: { username: name, password: name } });
    const users = {
        alice: login('alice'),
        bob: login('bob'),
        carol: login('carol'),
        admin: login('admin')
    };

    const ids = {
        laptop: '8b3e4c30-3d4f-4e5a-8c33-000000000001',
        monitor: '8b3e4c30-3d4f-4e5a-8c33-000000000002',
        chair: '8b3e4c30-3d4f-4e5a-8c33-000000000004',
        desk: '8b3e4c30-3d4f-4e5a-8c33-000000000005',
        northwind: '7f1c2a10-1b2d-4c3e-8a11-000000000001',
        contoso: '7f1c2a10-1b2d-4c3e-8a11-000000000002'
    };

    const futureDate = () => new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    const draftPath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=false)`;
    const activePath = (id) => `${base}/Requisitions(ID=${id},IsActiveEntity=true)`;
    const action = (id, name) => `${activePath(id)}/ProcurementService.${name}`;

    const createDepartment = async (id, { manager, annualBudget = 100000, currency = 'INR' } = {}) => {
        const response = await POST(`${base}/Departments`, {
            ID: id,
            name: `Department ${id}`,
            costCenter: `CC-${id}`,
            manager,
            annualBudget,
            currency_code: currency
        }, users.admin);
        if (response.status !== 201) throw new Error(`Department ${id} was not created: ${response.status}`);
    };

    const createDraft = async (user, department) => {
        const { data } = await POST(`${base}/Requisitions`, { title: 'Regression', department_ID: department, neededBy: futureDate() }, user);
        return data.ID;
    };

    const addItem = async (user, requisitionId, catalogItem, quantity, extra = {}) => {
        const { data } = await POST(`${draftPath(requisitionId)}/items`, {}, user);
        await PATCH(`${draftPath(requisitionId)}/items(ID=${data.ID},IsActiveEntity=false)`, {
            catalogItem_ID: catalogItem,
            quantity,
            ...extra
        }, user);
        return data.ID;
    };

    const addManualItem = (user, requisitionId, quantity, unitPrice) =>
        addItem(user, requisitionId, undefined, quantity, { unitPrice, description: 'Manual item' });

    const prepareDraft = async (user, department, lines) => {
        const id = await createDraft(user, department);
        for (const [catalogItem, quantity] of lines) await addItem(user, id, catalogItem, quantity);
        return id;
    };

    const activate = (user, id) => POST(`${draftPath(id)}/ProcurementService.draftActivate`, {}, user);

    const createRequisition = async (user, department, lines) => {
        const id = await prepareDraft(user, department, lines);
        await activate(user, id);
        return id;
    };

    const submitted = async (user, department, lines) => {
        const id = await createRequisition(user, department, lines);
        await POST(action(id, 'submit'), {}, user);
        return id;
    };

    const approved = async (user, department, lines, approver = users.bob) => {
        const id = await submitted(user, department, lines);
        await POST(action(id, 'approve'), { comment: 'Approved' }, approver);
        return id;
    };

    const requisition = async (id) => (await GET(activePath(id), users.admin)).data;

    const history = async (id) => {
        const { data } = await GET(`${base}/ApprovalHistory?$filter=requisition_ID eq ${id}&$orderby=createdAt`, users.admin);
        return data.value;
    };

    const refused = (promise) => Promise.resolve(promise).then(() => false, () => true);

    const failure = async (promise) => {
        const response = await promise;
        return { status: response.status, body: JSON.stringify(response.data) };
    };

    return {
        base,
        ...users,
        ids,
        futureDate,
        draftPath,
        activePath,
        action,
        createDepartment,
        createDraft,
        addItem,
        addManualItem,
        prepareDraft,
        activate,
        createRequisition,
        submitted,
        approved,
        requisition,
        history,
        failure,
        refused
    };
};
