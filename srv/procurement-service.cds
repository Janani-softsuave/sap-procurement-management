using { procurement as db } from '../db/schema';

@path     : 'procurement'
@requires : 'authenticated-user'
service ProcurementService {

    @odata.draft.enabled
    @restrict : [
        { grant : 'CREATE', to : 'Requester' },
        { grant : ['READ', 'UPDATE', 'DELETE'], to : 'Requester', where : 'createdBy = $user' },
        { grant : 'READ', to : ['Manager', 'Procurement'] },
        { grant : ['submit', 'cancel'], to : 'Requester', where : 'createdBy = $user' },
        { grant : ['approve', 'rejectRequisition'], to : 'Manager' },
        { grant : 'createPurchaseOrders', to : 'Procurement' },
        { grant : '*', to : 'Admin' }
    ]
    @cds.redirection.target
    entity Requisitions as projection on db.Requisitions {
        *,
        department.name as departmentName : String,
        virtual null as maySubmit  : Boolean,
        virtual null as mayApprove : Boolean,
        virtual null as mayOrder   : Boolean,
        virtual null as mayCancel  : Boolean
    } actions {
        action submit()                          returns Requisitions;
        action approve(comment : String(500))    returns Requisitions;
        action rejectRequisition(comment : String(500))     returns Requisitions;
        action cancel(comment : String(500))     returns Requisitions;
        action createPurchaseOrders()            returns Requisitions;
    };

    @restrict : [
        { grant : ['READ', 'CREATE', 'UPDATE', 'DELETE'], to : 'Requester', where : 'requisition.createdBy = $user' },
        { grant : 'READ', to : ['Manager', 'Procurement'] },
        { grant : '*', to : 'Admin' }
    ]
    entity RequisitionItems as projection on db.RequisitionItems;

    @readonly
    @restrict : [
        { grant : 'READ', to : 'Requester', where : 'requisition.createdBy = $user' },
        { grant : 'READ', to : ['Manager', 'Procurement', 'Admin'] }
    ]
    entity ApprovalHistory as projection on db.ApprovalHistory {
        *,
        fromState : Association to RequisitionStatuses on fromState.code = fromStatus,
        toState   : Association to RequisitionStatuses on toState.code   = toStatus
    };

    @readonly
    @restrict : [
        { grant : 'READ', to : 'Requester', where : 'requisition.createdBy = $user' },
        { grant : 'READ', to : ['Manager', 'Procurement', 'Admin'] }
    ]
    entity PurchaseOrders as projection on db.PurchaseOrders;

    @readonly
    @restrict : [
        { grant : 'READ', to : 'Requester', where : 'purchaseOrder.requisition.createdBy = $user' },
        { grant : 'READ', to : ['Manager', 'Procurement', 'Admin'] }
    ]
    entity PurchaseOrderItems as projection on db.PurchaseOrderItems;

    @restrict : [
        { grant : 'READ', to : ['Requester', 'Manager', 'Procurement'] },
        { grant : '*', to : 'Admin' }
    ]
    @cds.redirection.target
    entity Departments as projection on db.Departments;

    @restrict : [
        { grant : 'READ', to : ['Requester', 'Manager'] },
        { grant : '*', to : ['Procurement', 'Admin'] }
    ]
    entity Vendors as projection on db.Vendors;

    @restrict : [
        { grant : 'READ', to : ['Requester', 'Manager'] },
        { grant : '*', to : ['Procurement', 'Admin'] }
    ]
    entity CatalogItems as projection on db.CatalogItems;

    @readonly @cds.odata.valuelist
    entity RequisitionStatuses as projection on db.RequisitionStatuses;

    @readonly @cds.odata.valuelist
    entity Priorities as projection on db.Priorities;

    @readonly @cds.odata.valuelist
    entity ItemCategories as projection on db.ItemCategories;

    @readonly @cds.odata.valuelist
    entity VendorStatuses as projection on db.VendorStatuses;

    @readonly @cds.odata.valuelist
    entity PurchaseOrderStatuses as projection on db.PurchaseOrderStatuses;

    @readonly @cds.odata.valuelist
    entity ApprovalActions as projection on db.ApprovalActions;

    @readonly
    @requires : ['Requester', 'Manager', 'Procurement', 'Admin']
    entity DashboardKPIs as select from db.Requisitions {
        key 'ALL' as ID : String(3),
        count(*) as total : Integer,
        sum(case when status.code = 'SUBMITTED' then 1 else 0 end) as pendingApproval : Integer,
        sum(case when status.code = 'APPROVED' then 1 else 0 end) as approved : Integer,
        sum(case when status.code = 'ORDERED' then 1 else 0 end) as ordered : Integer,
        sum(case when status.code = 'REJECTED' then 1 else 0 end) as rejected : Integer,
        sum(case when status.code in ('APPROVED', 'ORDERED') then totalAmount else 0 end) as committedValue : Decimal(15, 2)
    };

    @readonly
    @requires : ['Requester', 'Manager', 'Procurement', 'Admin']
    entity RequisitionsByStatus as select from db.Requisitions {
        key status,
        status.criticality as criticality : Integer,
        count(*) as requisitions : Integer,
        sum(totalAmount) as amount : Decimal(15, 2)
    } group by status.code, status.criticality;

    @readonly
    @requires : ['Requester', 'Manager', 'Procurement', 'Admin']
    entity DepartmentBudgets as projection on db.Departments {
        ID,
        name,
        annualBudget,
        committedAmount,
        availableBudget,
        utilization,
        currency
    };

    type CurrentUser {
        id    : String;
        roles : many String;
    }

    @requires : 'authenticated-user'
    function me() returns CurrentUser;
}

annotate ProcurementService.Departments with {
    committedAmount @readonly;
};
