using ProcurementService as service from '../../srv/procurement-service';

annotate service.Requisitions with {
    ID                @UI.Hidden;
    number            @title : '{i18n>Number}';
    title             @title : '{i18n>Title}'          @mandatory;
    description       @title : '{i18n>Description}'    @UI.MultiLineText;
    department        @title : '{i18n>Department}'     @mandatory;
    requester         @title : '{i18n>Requester}'      @Core.Computed;
    priority          @title : '{i18n>Priority}';
    status            @title : '{i18n>Status}'         @Common.FieldControl : #ReadOnly;
    neededBy          @title : '{i18n>NeededBy}'       @mandatory;
    justification     @title : '{i18n>Justification}'  @UI.MultiLineText;
    currency          @title : '{i18n>Currency}'       @Common.FieldControl : #ReadOnly;
    totalAmount       @title : '{i18n>TotalAmount}'    @Measures.ISOCurrency : currency_code  @Core.Computed;
    departmentName    @title : '{i18n>Department}';
    statusText        @title : '{i18n>Status}';
    priorityText      @title : '{i18n>Priority}';
    createdAt         @title : '{i18n>CreatedAt}';
    createdBy         @title : '{i18n>CreatedBy}';
};

annotate service.RequisitionItems with {
    ID           @UI.Hidden;
    position     @title : '{i18n>Position}'     @Core.Computed;
    catalogItem  @title : '{i18n>Material}';
    description  @title : '{i18n>Description}';
    category     @title : '{i18n>Category}'     @Common.FieldControl : #ReadOnly;
    quantity     @title : '{i18n>Quantity}';
    unit         @title : '{i18n>Unit}'         @Common.FieldControl : #ReadOnly;
    unitPrice    @title : '{i18n>UnitPrice}'    @Measures.ISOCurrency : requisition.currency_code;
    netAmount    @title : '{i18n>NetAmount}'    @Measures.ISOCurrency : requisition.currency_code  @Core.Computed;
    vendor       @title : '{i18n>Vendor}'       @Common.FieldControl : #ReadOnly;
    deliveryDate @title : '{i18n>DeliveryDate}';
};

annotate service.ApprovalHistory with {
    ID         @UI.Hidden;
    action     @title : '{i18n>Action}';
    actor      @title : '{i18n>Actor}';
    comment    @title : '{i18n>Comment}';
    fromStatus @title : '{i18n>FromStatus}';
    toStatus   @title : '{i18n>ToStatus}';
    createdAt  @title : '{i18n>PerformedAt}';
};

annotate service.PurchaseOrders with {
    ID          @UI.Hidden;
    number      @title : '{i18n>PoNumber}';
    vendor      @title : '{i18n>Vendor}';
    status      @title : '{i18n>Status}';
    orderDate   @title : '{i18n>OrderDate}';
    totalAmount @title : '{i18n>TotalAmount}' @Measures.ISOCurrency : currency_code;
};

annotate service.Departments with {
    ID              @title : '{i18n>Code}'         @Common.Text : name  @Common.TextArrangement : #TextFirst;
    name            @title : '{i18n>Name}';
    costCenter      @title : '{i18n>CostCenter}';
    manager         @title : '{i18n>Manager}';
    annualBudget    @title : '{i18n>AnnualBudget}';
    committedAmount @title : '{i18n>Committed}';
    availableBudget @title : '{i18n>AvailableBudget}';
};

annotate service.Vendors with {
    ID           @UI.Hidden;
    vendorNumber @title : '{i18n>Code}';
    name         @title : '{i18n>Name}';
    country      @title : '{i18n>Country}';
    email        @title : '{i18n>Email}';
    phone        @title : '{i18n>Phone}';
    rating       @title : '{i18n>Rating}';
    riskScore    @title : '{i18n>RiskScore}';
    paymentTerms @title : '{i18n>PaymentTerms}';
    status       @title : '{i18n>Status}';
};

annotate service.CatalogItems with {
    ID          @UI.Hidden;
    itemNumber  @title : '{i18n>Code}';
    description @title : '{i18n>Description}';
    category    @title : '{i18n>Category}';
    unit        @title : '{i18n>Unit}';
    unitPrice   @title : '{i18n>UnitPrice}';
};

annotate service.Requisitions with actions {
    submit                @title : '{i18n>Submit}';
    approve               @title : '{i18n>Approve}';
    rejectRequisition     @title : '{i18n>Reject}';
    cancel                @title : '{i18n>Cancel}';
    createPurchaseOrders  @title : '{i18n>CreatePurchaseOrders}';
};

annotate service.Requisitions actions {
    submit               @Core.OperationAvailable : { $edmJson : { $Path : 'in/canSubmit' } };
    approve              @Core.OperationAvailable : { $edmJson : { $Path : 'in/canApprove' } };
    rejectRequisition    @Core.OperationAvailable : { $edmJson : { $Path : 'in/canApprove' } };
    cancel               @Core.OperationAvailable : { $edmJson : { $Path : 'in/canCancel' } };
    createPurchaseOrders @Core.OperationAvailable : { $edmJson : { $Path : 'in/canOrder' } };
};

annotate service.Requisitions with {
    canSubmit            @UI.Hidden;
    canApprove           @UI.Hidden;
    canOrder             @UI.Hidden;
    canCancel            @UI.Hidden;
    statusCriticality    @UI.Hidden;
    priorityCriticality  @UI.Hidden;
};
