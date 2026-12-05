using { cuid, managed, Currency, Country, sap.common.CodeList } from '@sap/cds/common';

namespace procurement;

type Amount    : Decimal(15, 2);
type Quantity  : Decimal(13, 3);
type EmailType : String(255);
type UserId    : String(255);

entity RequisitionStatuses : CodeList {
    key code        : String(12);
        criticality : Integer;
}

entity Priorities : CodeList {
    key code        : String(1);
        criticality : Integer;
}

entity ItemCategories : CodeList {
    key code : String(12);
}

entity VendorStatuses : CodeList {
    key code        : String(10);
        criticality : Integer;
}

entity PurchaseOrderStatuses : CodeList {
    key code        : String(10);
        criticality : Integer;
}

entity ApprovalActions : CodeList {
    key code        : String(12);
        criticality : Integer;
}

entity Departments {
    key ID              : String(10);
        name            : String(80);
        costCenter      : String(10);
        manager         : UserId;
        annualBudget    : Amount;
        committedAmount : Amount default 0;
        currency        : Currency;
        availableBudget : Amount = annualBudget - committedAmount;
        utilization     : Decimal(5, 2) = case when annualBudget > 0 then committedAmount * 100 / annualBudget else 0 end;
}

entity Vendors : cuid, managed {
    vendorNumber : String(10);
    name         : String(100);
    country      : Country;
    email        : EmailType;
    phone        : String(30);
    rating       : Decimal(2, 1);
    riskScore    : Decimal(5, 2);
    paymentTerms : String(30);
    status       : Association to VendorStatuses default 'ACTIVE';
}

entity CatalogItems : cuid, managed {
    itemNumber  : String(12);
    description : String(200);
    category    : Association to ItemCategories;
    unit        : String(3);
    unitPrice   : Amount;
    currency    : Currency;
    vendor      : Association to Vendors;
}

@assert.unique : { number : [number] }
entity Requisitions : cuid, managed {
    number           : String(12);
    title            : String(120);
    description      : String(1000);
    department       : Association to Departments;
    requester        : UserId;
    priority         : Association to Priorities default 'M';
    status           : Association to RequisitionStatuses default 'NEW';
    neededBy         : Date;
    justification    : String(1000);
    currency         : Currency;
    totalAmount      : Amount default 0;
    statusCriticality : Integer = case
        when status.code in ('APPROVED', 'ORDERED') then 3
        when status.code = 'SUBMITTED' then 2
        when status.code in ('REJECTED', 'CANCELLED') then 1
        else 0
    end;
    priorityCriticality : Integer = case
        when priority.code = 'H' then 1
        when priority.code = 'M' then 2
        else 3
    end;
    canSubmit        : Boolean = case when status.code = 'NEW' then true else false end;
    canApprove       : Boolean = case when status.code = 'SUBMITTED' then true else false end;
    canOrder         : Boolean = case when status.code = 'APPROVED' then true else false end;
    canCancel        : Boolean = case when status.code in ('NEW', 'SUBMITTED', 'APPROVED') then true else false end;
    items            : Composition of many RequisitionItems on items.requisition = $self;
    approvals        : Composition of many ApprovalHistory on approvals.requisition = $self;
    purchaseOrders   : Association to many PurchaseOrders on purchaseOrders.requisition = $self;
}

entity RequisitionItems : cuid {
    requisition  : Association to Requisitions;
    position     : Integer;
    catalogItem  : Association to CatalogItems;
    description  : String(200);
    category     : Association to ItemCategories;
    quantity     : Quantity default 1;
    unit         : String(3);
    unitPrice    : Amount;
    netAmount    : Amount = quantity * unitPrice;
    vendor       : Association to Vendors;
    deliveryDate : Date;
}

entity ApprovalHistory : cuid, managed {
    requisition : Association to Requisitions;
    action      : Association to ApprovalActions;
    actor       : UserId;
    comment     : String(500);
    fromStatus  : String(12);
    toStatus    : String(12);
}

@assert.unique : {
    number            : [number],
    requisitionVendor : [requisition, vendor]
}
entity PurchaseOrders : cuid, managed {
    number      : String(12);
    requisition : Association to Requisitions;
    vendor      : Association to Vendors;
    status      : Association to PurchaseOrderStatuses default 'OPEN';
    orderDate   : Date;
    currency    : Currency;
    totalAmount : Amount default 0;
    items       : Composition of many PurchaseOrderItems on items.purchaseOrder = $self;
}

entity PurchaseOrderItems : cuid {
    purchaseOrder : Association to PurchaseOrders;
    position      : Integer;
    description   : String(200);
    quantity      : Quantity;
    unit          : String(3);
    unitPrice     : Amount;
    netAmount     : Amount = quantity * unitPrice;
}

@assert.unique : { requisition : [requisition] }
entity BudgetCommitments : cuid, managed {
    requisition : Association to Requisitions;
    department  : Association to Departments;
    amount      : Amount;
    currency    : Currency;
    status      : String(10) default 'COMMITTED';
    releasedAt  : Timestamp;
}

entity NumberRanges {
    key series  : String(10);
        current : Integer default 0;
}
