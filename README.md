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
| Vendors | Blocked vendors cannot be used when saving a requisition and are checked again when purchase orders are created; one blocked vendor stops the whole order |
| Currency | A draft takes the currency of its department; catalog prices must be in that currency and the budget currency must still match at approval |
| Amounts | Calculated in whole cents and rounded half up per line, so totals never drift |
| Budget | Checked on submit, committed on approval, released on cancellation (see the budget ledger) |
| Segregation of duties | Nobody can approve or reject their own requisition, administrators included |
| Department manager | Only the manager of the department decides; a department without a manager can only be decided by an administrator |
| Rejection | A comment is mandatory, the requester can revise and resubmit |
| Deletion | Only a requisition that was never submitted can be deleted; everything else is cancelled so history and budget stay intact |
| Purchase orders | One order per vendor, created from the approved items, all or nothing |
| Audit trail | Every transition is stored in the approval history and written to the audit log |

## Architecture

```
db/            CDS domain model, the code lists and the INR currency record (the only data that is deployed)
srv/           ProcurementService, handlers, shared libraries, message texts
app/
  requisitions Fiori elements List Report and Object Page (draft enabled)
  dashboard    SAPUI5 dashboard with KPI tiles, status and budget overview
  router       SAP Application Router (deployment only)
test/          Jest tests and the sample data used in development and tests
scripts/       Preflight check, trial descriptor generator, master data loader and workflow smoke test
.github/       CI workflow
mta.yaml       Cloud Foundry deployment descriptor
xs-security.json  XSUAA scopes, role templates and role collections
```

| Layer | Technology |
| --- | --- |
| Persistence | SQLite locally, SAP HANA Cloud when deployed |
| Service | CAP Node.js, OData V4, draft handling, `@restrict` authorization |
| Requisition UI | Fiori elements driven by CDS annotations |
| Dashboard UI | SAPUI5 freestyle with theme switching, English only, amounts in Indian rupees (₹) |
| Entry point | SAP Application Router with the HTML5 Application Repository |
| Audit | `@cap-js/audit-logging` with the SAP Audit Log service |

## Budget ledger

Every approved requisition has exactly one row in `BudgetCommitments` (amount, currency, department, status `COMMITTED` or `RELEASED`, release time). The row is created in the same transaction as the approval and is the source of truth for the budget.

- Approval reserves the amount with a single guarded update: it only succeeds while `annualBudget - committedAmount` still covers the amount, so two approvals racing for the last budget cannot both succeed.
- Cancelling an approved requisition marks its commitment `RELEASED` and returns the amount. A cancellation without an active commitment is refused and rolled back.
- `Departments.committedAmount` is a running total kept in step with the ledger. It is read-only in the service; only the ledger functions change it.
- A requisition can only be committed once (unique constraint on the requisition).
- The test suite checks that the counter of every department equals the sum of its open commitments.

## Document numbers

Requisition numbers (`PR-000001`) and purchase order numbers (`PO-000001`) come from the `NumberRanges` table. A number is taken by an atomic increment inside the transaction that creates the document, so concurrent requests receive different numbers and a rolled-back request does not use one. Drafts that are never activated do not consume numbers.

If a range row is missing it is recreated from the highest number in use, so a new system starts at 1. In development the sample data (`test/data/procurement-NumberRanges.csv`) starts the ranges after the sample documents. Unique constraints protect requisition numbers, purchase order numbers, one order per requisition and vendor, and one commitment per requisition.

## Roles and identity

| Role | Can do |
| --- | --- |
| Requester | Create, edit, submit and cancel own requisitions |
| Manager | Read all requisitions, approve or reject for the departments they manage |
| Procurement | Read all requisitions, create purchase orders, maintain vendors and catalog |
| Admin | Everything except deleting requisitions that have history |

Requesters only see items, approval history and purchase orders of their own requisitions.

Local mock users: `alice` (Requester), `bob` (Requester and Manager), `carol` (Procurement), `admin` (Admin). The password equals the user name.

**Department managers.** `Departments.manager` must contain the login name that the identity provider puts in the `user_name` claim of the XSUAA token. This is the value CAP exposes as the user id (verified in the `@sap/cds` authentication middleware and covered by `test/identity.test.js`). The comparison ignores case and surrounding blanks. Scopes become roles by removing the `xsappname` prefix, so the scope names in `xs-security.json` must stay `Requester`, `Manager`, `Procurement` and `Admin`; a test checks that every role used in the service is defined there. If several identity providers are connected to the subaccount, make sure their login names cannot collide.

## Audit logging

The application writes to the audit log through `@cap-js/audit-logging`.

| Event | When |
| --- | --- |
| `SecurityEvent` `REQUISITION_SUBMIT`, `_APPROVE`, `_REJECT`, `_CANCEL`, `PURCHASE_ORDERS_CREATE` | After the operation succeeded, in the same transaction, with the requisition number, department, amount, currency and status |
| `SecurityEvent` `..._DENIED` | A decision was refused for segregation of duties or because the user is not the department manager |
| `ConfigurationModified` | Vendor status, catalog price, currency and vendor, department manager, annual budget and budget currency are created or changed, with old and new value |

Entries of successful operations go through the persistent outbox, so they are only delivered if the business transaction commits. Locally the entries are printed to the console with the prefix `[audit-log]`. When deployed they are sent to the SAP Audit Log service bound to the service module.

## Getting started

```
npm install
npm run watch
```

Development and the tests start with sample requisitions, departments, vendors and catalog items from `test/data`. They are never part of a production build.

| URL | Content |
| --- | --- |
| http://localhost:4004/launchpad.html | Fiori launchpad with both applications |
| http://localhost:4004/requisitions/webapp/index.html | Purchase requisitions |
| http://localhost:4004/dashboard/webapp/index.html | Dashboard |
| http://localhost:4004/odata/v4/procurement | OData service |

```
npm test
```

Frontend checks run inside each application folder:

```
cd app/requisitions
npm ci
npm run lint
npm run build
```

## Continuous integration

`.github/workflows/ci.yml` runs on pushes to `main` and `develop` and on pull requests:

1. **Backend**: `npm ci`, `npm test`, `cds build --production`.
2. **Frontend** (both applications): `npm ci`, the UI5 linter, `npm run build`.
3. **MTA**: `mbt build` once the previous jobs succeeded; the archive is kept as a build artifact.

`test/deployment.test.js` also checks the descriptor, the approuter routes, the runtime dependencies and the workflow itself.

## Deployment

### Target architecture

```
Browser ──▶ Application Router ──▶ HTML5 Application Repository (runtime)   /procurementrequisitions, /procurementdashboard
                │
                └──▶ destination srv-api ──▶ CAP service (XSUAA, SAP HANA Cloud, Audit Log)   /odata/**
```

The approuter authenticates users with XSUAA, serves the applications from the HTML5 Application Repository and forwards `/odata/**` with the user token to the `srv-api` destination, which is generated from the service module in `mta.yaml`. The XSUAA redirect URIs are derived from the approuter domain.

### Data

| Folder | Content | Deployed |
| --- | --- | --- |
| `db/data` | Code lists (statuses, priorities, categories, approval actions) and the INR currency record | Yes, with every deployment |
| `test/data` | Sample requisitions, items, history, purchase orders, ledger, departments, vendors, catalog items and number ranges | No, only in development and tests |

Everything in `db/data` is imported by the HDI deployment each time and is therefore managed by the deployment: changes made at runtime to those rows are overwritten. Never move transactional or master data there, otherwise a redeployment would reset number ranges and committed budgets. CAP's preset for `cds.requires.db.data` lists `test/data` only in the development profile; production lists `db/data` and `db/csv`, which is why no `db/csv` folder may exist. `test/production.test.js` builds the production artifacts and fails if any sample record would be deployed. To start a local system without sample data run `CDS_CONFIG='{"requires":{"db":{"data":["db/data"]}}}' npm start`.

**Master data for a new system.** The application has no screens for master data. Before the first use create the following through the OData service with a user that has the role in brackets:

| Entity | Role | Fields to maintain |
| --- | --- | --- |
| `Departments` | Admin | `ID`, `name`, `costCenter`, `manager` (login name, see above), `annualBudget`, `currency_code` |
| `Vendors` | Procurement or Admin | `vendorNumber`, `name`, `country_code`, `email`, `paymentTerms` |
| `CatalogItems` | Procurement or Admin | `itemNumber`, `description`, `category_code`, `unit`, `unitPrice`, `currency_code`, `vendor_ID` |

`committedAmount` cannot be set; it follows the budget ledger. Number ranges are created automatically with the first document.

`scripts/load-master-data.js` loads a JSON file with departments, vendors and catalog items through that service (see the deployment steps). It only creates what is missing, never changes existing records, and refuses to run while a department manager is still the placeholder `REPLACE_WITH_MANAGER_LOGIN`. Copy `scripts/master-data.example.json` to `scripts/master-data.local.json` (ignored by Git, so real login names are not committed) and adapt it.

### Requirements

- SAP BTP subaccount with the Cloud Foundry environment enabled and a space (a trial account is sufficient).
- Entitlements: SAP HANA Cloud (instance running and mapped to the space), Authorization and Trust Management (`application` plan), HTML5 Application Repository (`app-host` and `app-runtime`) and, for the full descriptor only, the Audit Log service (`premium` plan as set in `mta.yaml`).
- Cloud Foundry CLI version 8 with the `multiapps` plugin, the Cloud MTA Build Tool (`mbt`), GNU `make`, Node.js 22.
- At least two people who can sign in: segregation of duties forbids deciding on your own requisition, so the requester and the department manager must be different users.

`npm run preflight` checks all of this that can be checked from the command line and prints how to resolve each gap (`npm run preflight -- --variant full` also checks the Audit Log service). It only reads; it never creates or changes anything.

The Cloud Foundry Node.js buildpack runs the service with `NODE_ENV=production`. That selects the `[production]` profile (XSUAA, SAP HANA, SAP Audit Log service). The mocked users in `package.json` belong to the `[development]` profile and are not active in production; `test/production.test.js` checks the resolved production configuration.

### Two descriptors

| File | Audit log | Use |
| --- | --- | --- |
| `mta.yaml` | SAP Audit Log service, `premium` plan | Subaccounts with the Audit Log entitlement |
| `mta-trial.yaml` | Console output in the application log (`CDS_CONFIG` switches the audit service) | Trial and development accounts without that entitlement |

`mta-trial.yaml` is generated from `mta.yaml` with `npm run descriptor:trial`; a test fails if the two drift apart. Both use the same MTA id, so a later switch to the full descriptor updates the same deployment.

### Build and deploy

```
mbt build                                  (full descriptor)
mbt build -f mta-trial.yaml                (trial descriptor)
cf login -a https://api.cf.<region>.hana.ondemand.com --sso
cf target -o <org> -s <space>
cf deploy mta_archives/sap-procurement-management_1.0.0.mtar
```

`mbt build` runs through GNU `make`. Where `make` is not installed (typically Windows) run the CI workflow instead, or execute the steps that `mbt init` writes to `Makefile.mta` one by one: `mbt validate`, `mbt project build -p=pre`, `mbt module build -m=<module> -p=cf` for each module, `mbt project build -p=post`, `mbt gen meta -p=cf`, `mbt gen mtar` and `mbt clean`. Check that `mbt --version` prints a version first; a missing binary makes `mbt` exit silently without building anything.

### First deployment to a trial or development space

1. **Prepare the account.** In the BTP cockpit enable Cloud Foundry, create a space, and under Entitlements add the plans listed above. Create an SAP HANA Cloud instance for that space in SAP HANA Cloud Central and wait until it is `RUNNING`. Trial instances stop every night and must be started again before deploying or using the application.
2. **Install the tools** and run `npm run preflight -- --variant trial`. Resolve every `FAIL`; the output states how.
3. **Build and deploy** as shown above. A first deployment creates the services, the database containers and the applications `procurement-srv`, `procurement-approuter` and `procurement-db-deployer`, plus a temporary content deployer. Watch `cf logs procurement-db-deployer --recent` and `cf logs procurement-srv --recent` if a step fails; the service is started once `/health` answers.
4. **Create users and assign roles.** In the cockpit open Security, Role Collections, and assign the collections to the users:

   | Person | Role collections | Used for |
   | --- | --- | --- |
   | Person A | Procurement Requester, Procurement Administrator | Raises requisitions, loads departments |
   | Person B | Procurement Manager, Procurement Buyer | Approves for the department, creates purchase orders |

   Sign out and in again after changing roles. The department manager is stored as the login name that the identity provider puts in the `user_name` claim of the token, which is usually the e-mail address; case and surrounding blanks are ignored.
5. **Load the master data.** Copy `scripts/master-data.example.json`, set the managers of the departments to the login name of Person B, and run the loader against the service route of `procurement-srv` (`cf apps` shows it). It needs a token with the Admin role for departments and with the Procurement or Admin role for vendors and the catalog:

   ```
   node scripts/load-master-data.js --url https://<srv-route>/odata/v4/procurement --file scripts/master-data.local.json --admin-token <token of A> --procurement-token <token of A>
   ```

6. **Get tokens.** The scripts accept bearer tokens (`--admin-token`, `--requester-token`, `--manager-token`, `--buyer-token`, or the environment variables `ADMIN_TOKEN`, `PROCUREMENT_TOKEN`, `REQUESTER_TOKEN`, `MANAGER_TOKEN`, `BUYER_TOKEN`). `cf env procurement-srv` shows the `clientid`, `clientsecret` and `url` of the XSUAA instance (reading the environment changes nothing). For a person who signs in with the SAP ID service open `<url>/passcode`, copy the one-time code and exchange it, for example `curl -s -u "<clientid>:<clientsecret>" -d "grant_type=password" -d "passcode=<code>" "<url>/oauth/token"`; use the `access_token` of the response. Check this flow against the current SAP documentation for your identity provider, it has not been exercised for this project.
7. **Run the workflow check.** It raises a requisition, submits it, approves it as the department manager, creates the purchase orders and checks the refusals on the way:

   ```
   node scripts/smoke-test.js --url https://<srv-route>/odata/v4/procurement --department IT --items MAT-1001:2,MAT-2001:1 --requester-token <A> --manager-token <B> --buyer-token <B>
   ```

   It leaves the requisition in the system; ordered requisitions cannot be deleted.
8. **Check both applications in the browser** through the approuter route (`cf apps`). `/procurementrequisitions/index.html` and `/procurementdashboard/index.html` are the entry points. Sign in as Person A: create a requisition, add items from the catalog and submit. Sign in as Person B: open the requisition, approve it, create the purchase orders, and check the approval history, purchase orders and dashboard figures. A person without a role collection must get no data and no actions.
9. **Check the audit entries.** With the trial descriptor run `cf logs procurement-srv --recent` and look for lines starting with `[audit-log]`; with the full descriptor open the Audit Log service in the cockpit.
10. **Remove everything again if needed:** `cf undeploy sap-procurement-management --delete-services --delete-service-keys`.

### Verification status

| Item | Status |
| --- | --- |
| Backend, script and deployment tests, including the production build | Executed, all passing |
| `cds build --production` for SAP HANA and Node.js | Executed in a temporary folder by the tests |
| Frontend lint and build | Executed, succeed |
| Both frontends in a browser against an empty and a loaded local system | Executed, no errors, empty states shown |
| Complete requisition-to-purchase-order workflow with three identities on a system that started without data | Executed locally (mocked users) |
| Master data loader, including its second run and its refusal of the placeholder | Executed locally |
| MTA archive | Built with the steps of the `mbt` recipe in a clean copy (validation, all six modules, metadata, archive); contents inspected. `mbt build` itself needs GNU `make` and was not run |
| `mta.yaml` and `mta-trial.yaml` against the MTA schema | Executed with `mbt validate` in strict mode |
| SQL for SAP HANA | Generated with the SAP HANA driver and reviewed; not executed on a database |
| Approuter route to the service | Executed locally with authentication switched off |
| Cloud Foundry login, entitlements, XSUAA login and role assignment, token forwarding, HTML5 repository routing and welcome file, HDI deployment, SAP HANA runtime, Audit Log service, buildpack runtime, token retrieval | Not tested, requires a BTP account |
