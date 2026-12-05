# SAP Procurement Management

Purchase requisition management built on SAP Cloud Application Programming Model (Node.js), SAP Fiori elements (OData V4) and SAPUI5. An employee raises a requisition with several items, a manager approves or rejects it, and procurement turns it into purchase orders per vendor.

## Business process

```
New ──submit──▶ Pending Approval ──approve──▶ Approved ──createPurchaseOrders──▶ Ordered
                       │                         │
                       └──reject──▶ Rejected     └──cancel──▶ Cancelled (budget released)
```

| Rule | Behaviour |
| --- | --- |
| Items | At least one item, quantity above zero, price not negative |
| Delivery date | Cannot be in the past |
| Vendors | Blocked vendors cannot be used |
| Budget | Checked on submit and on approval, committed on approval, released on cancellation |
| Segregation of duties | Nobody can approve or reject their own requisition |
| Department manager | Only the department manager (or an administrator) can approve |
| Rejection | A comment is mandatory, the requester can revise and resubmit |
| Purchase orders | One order per vendor, created from the approved items |
| Audit trail | Every transition is stored in the approval history |

## Architecture

```
db/            CDS domain model, code lists with translations, sample data
srv/           ProcurementService, handlers, shared libraries, message texts
app/
  requisitions Fiori elements List Report and Object Page (draft enabled)
  dashboard    SAPUI5 dashboard with KPI tiles, status and budget overview
test/          Jest API tests running against the in-memory database
mta.yaml       Cloud Foundry deployment descriptor
xs-security.json  XSUAA scopes, role templates and role collections
```

| Layer | Technology |
| --- | --- |
| Persistence | SQLite locally, SAP HANA Cloud when deployed |
| Service | CAP Node.js, OData V4, draft handling, `@restrict` authorization |
| Requisition UI | Fiori elements driven by CDS annotations |
| Dashboard UI | SAPUI5 freestyle with theme and language switching |

## Roles

| Role | Can do |
| --- | --- |
| Requester | Create, edit, submit and cancel own requisitions |
| Manager | Read all requisitions, approve or reject |
| Procurement | Read all requisitions, create purchase orders, maintain vendors and catalog |
| Admin | Everything |

Local mock users: `alice` (Requester), `bob` (Requester and Manager), `carol` (Procurement), `admin` (Admin). The password equals the user name.

## Languages and themes

The user interface, code lists and server messages are translated into English, German, French and Spanish. The dashboard offers a language selector and the SAP Horizon light, dark and high contrast themes; the choice is remembered in the browser. Inside the SAP Fiori launchpad the standard user settings apply.

## Getting started

```
npm install
npm run watch
```

| URL | Content |
| --- | --- |
| http://localhost:4004/launchpad.html | Fiori launchpad with both applications |
| http://localhost:4004/requisitions/webapp/index.html | Purchase requisitions |
| http://localhost:4004/dashboard/webapp/index.html | Dashboard |
| http://localhost:4004/odata/v4/procurement | OData service |

```
npm test
```

## Deployment

```
npm run build
mbt build
cf deploy mta_archives/sap-procurement-management_1.0.0.mtar
```

Assign the role collections `Procurement Requester`, `Procurement Manager`, `Procurement Buyer` and `Procurement Administrator` to users in the SAP BTP cockpit.
