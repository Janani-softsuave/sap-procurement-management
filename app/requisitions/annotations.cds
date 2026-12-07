using ProcurementService as service from '../../srv/procurement-service';

annotate service.Requisitions with @(
    Common.SemanticKey : [number],

    UI.HeaderInfo : {
        TypeName       : '{i18n>Requisition}',
        TypeNamePlural : '{i18n>Requisitions}',
        Title          : { Value : number },
        Description    : { Value : title },
        TypeImageUrl   : 'sap-icon://cart-approval'
    },

    UI.SelectionFields : [
        status_code,
        priority_code,
        department_ID,
        neededBy,
        createdBy
    ],

    UI.LineItem : [
        { $Type : 'UI.DataField', Value : number,      ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : title,       ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : department_ID, ![@UI.Importance] : #Medium },
        {
            $Type       : 'UI.DataField',
            Value       : priority_code,
            Criticality : priorityCriticality,
            ![@UI.Importance] : #Medium
        },
        {
            $Type                    : 'UI.DataField',
            Value                    : status_code,
            Criticality              : statusCriticality,
            CriticalityRepresentation : #WithIcon,
            ![@UI.Importance]        : #High
        },
        { $Type : 'UI.DataField', Value : neededBy,    ![@UI.Importance] : #Medium },
        { $Type : 'UI.DataField', Value : totalAmount, ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : createdBy,   ![@UI.Importance] : #Low }
    ],

    UI.PresentationVariant : {
        SortOrder      : [{ Property : createdAt, Descending : true }],
        Visualizations : ['@UI.LineItem']
    },

    UI.SelectionVariant #All : {
        Text          : '{i18n>AllRequisitions}',
        SelectOptions : []
    },

    UI.SelectionVariant #Pending : {
        Text          : '{i18n>PendingApproval}',
        SelectOptions : [{
            PropertyName : status_code,
            Ranges       : [{ Sign : #I, Option : #EQ, Low : 'SUBMITTED' }]
        }]
    },

    UI.SelectionVariant #Approved : {
        Text          : '{i18n>ReadyToOrder}',
        SelectOptions : [{
            PropertyName : status_code,
            Ranges       : [{ Sign : #I, Option : #EQ, Low : 'APPROVED' }]
        }]
    },

    UI.SelectionVariant #Ordered : {
        Text          : '{i18n>Ordered}',
        SelectOptions : [{
            PropertyName : status_code,
            Ranges       : [{ Sign : #I, Option : #EQ, Low : 'ORDERED' }]
        }]
    },

    UI.Identification : [
        { $Type : 'UI.DataFieldForAction', Action : 'ProcurementService.submit', ![@UI.Hidden] : (not maySubmit),               Label : '{i18n>Submit}',               Criticality : #Positive },
        { $Type : 'UI.DataFieldForAction', Action : 'ProcurementService.approve', ![@UI.Hidden] : (not mayApprove),              Label : '{i18n>Approve}',              Criticality : #Positive },
        { $Type : 'UI.DataFieldForAction', Action : 'ProcurementService.rejectRequisition', ![@UI.Hidden] : (not mayApprove),    Label : '{i18n>Reject}',               Criticality : #Negative },
        { $Type : 'UI.DataFieldForAction', Action : 'ProcurementService.createPurchaseOrders', ![@UI.Hidden] : (not mayOrder), Label : '{i18n>CreatePurchaseOrders}', Criticality : #Positive },
        { $Type : 'UI.DataFieldForAction', Action : 'ProcurementService.cancel', ![@UI.Hidden] : (not mayCancel),               Label : '{i18n>Cancel}',               Criticality : #Negative }
    ],

    UI.DataPoint #Status : {
        Value                     : status_code,
        Title                     : '{i18n>Status}',
        Criticality               : statusCriticality,
        CriticalityRepresentation : #WithIcon
    },

    UI.DataPoint #Total : {
        Value : totalAmount,
        Title : '{i18n>TotalAmount}'
    },

    UI.DataPoint #NeededBy : {
        Value : neededBy,
        Title : '{i18n>NeededBy}'
    },

    UI.HeaderFacets : [
        { $Type : 'UI.ReferenceFacet', Target : '@UI.DataPoint#Status' },
        { $Type : 'UI.ReferenceFacet', Target : '@UI.DataPoint#Total' },
        { $Type : 'UI.ReferenceFacet', Target : '@UI.DataPoint#NeededBy' }
    ],

    UI.Facets : [
        {
            $Type  : 'UI.CollectionFacet',
            ID     : 'GeneralInformation',
            Label  : '{i18n>GeneralInformation}',
            Facets : [
                { $Type : 'UI.ReferenceFacet', ID : 'RequestData',   Label : '{i18n>RequestData}',   Target : '@UI.FieldGroup#Request' },
                { $Type : 'UI.ReferenceFacet', ID : 'Justification', Label : '{i18n>Justification}', Target : '@UI.FieldGroup#Justification' }
            ]
        },
        { $Type : 'UI.ReferenceFacet', ID : 'ItemsFacet',     Label : '{i18n>ItemsSection}',    Target : 'items/@UI.LineItem' },
        { $Type : 'UI.ReferenceFacet', ID : 'ApprovalFacet',  Label : '{i18n>ApprovalSection}', Target : 'approvals/@UI.LineItem' },
        { $Type : 'UI.ReferenceFacet', ID : 'OrdersFacet',    Label : '{i18n>OrdersSection}',   Target : 'purchaseOrders/@UI.LineItem' }
    ],

    UI.FieldGroup #Request : {
        Data : [
            { $Type : 'UI.DataField', Value : title },
            { $Type : 'UI.DataField', Value : department_ID },
            { $Type : 'UI.DataField', Value : priority_code },
            { $Type : 'UI.DataField', Value : neededBy },
            { $Type : 'UI.DataField', Value : requester },
            { $Type : 'UI.DataField', Value : currency_code }
        ]
    },

    UI.FieldGroup #Justification : {
        Data : [
            { $Type : 'UI.DataField', Value : description },
            { $Type : 'UI.DataField', Value : justification }
        ]
    }
);

annotate service.Requisitions with {
    department @(
        Common.Text            : departmentName,
        Common.TextArrangement : #TextFirst,
        Common.ValueList       : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'Departments',
            Parameters     : [
                { $Type : 'Common.ValueListParameterInOut',      LocalDataProperty : department_ID, ValueListProperty : 'ID' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'costCenter' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'availableBudget' }
            ]
        }
    );
    status   @(
        Common.Text                : status.name,
        Common.TextArrangement     : #TextOnly,
        Common.ValueListWithFixedValues
    );
    priority @(
        Common.Text                : priority.name,
        Common.TextArrangement     : #TextOnly,
        Common.ValueListWithFixedValues
    );
};

annotate service.RequisitionItems with @(
    UI.HeaderInfo : {
        TypeName       : '{i18n>Item}',
        TypeNamePlural : '{i18n>ItemsSection}',
        Title          : { Value : description }
    },

    UI.LineItem : [
        { $Type : 'UI.DataField', Value : position,     ![@UI.Importance] : #Low },
        { $Type : 'UI.DataField', Value : catalogItem_ID, ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : description,  ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : category_code, ![@UI.Importance] : #Medium },
        { $Type : 'UI.DataField', Value : quantity,     ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : unit,         ![@UI.Importance] : #Medium },
        { $Type : 'UI.DataField', Value : unitPrice,    ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : netAmount,    ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : vendor_ID,    ![@UI.Importance] : #Medium },
        { $Type : 'UI.DataField', Value : deliveryDate, ![@UI.Importance] : #Low }
    ],

    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : '{i18n>Item}', Target : '@UI.FieldGroup#Item' }
    ],

    UI.FieldGroup #Item : {
        Data : [
            { $Type : 'UI.DataField', Value : catalogItem_ID },
            { $Type : 'UI.DataField', Value : description },
            { $Type : 'UI.DataField', Value : quantity },
            { $Type : 'UI.DataField', Value : unit },
            { $Type : 'UI.DataField', Value : unitPrice },
            { $Type : 'UI.DataField', Value : vendor_ID },
            { $Type : 'UI.DataField', Value : deliveryDate }
        ]
    }
);

annotate service.RequisitionItems with {
    catalogItem @(
        Common.Text            : catalogItem.description,
        Common.TextArrangement : #TextOnly,
        Common.ValueList       : {
            $Type          : 'Common.ValueListType',
            CollectionPath : 'CatalogItems',
            Parameters     : [
                { $Type : 'Common.ValueListParameterInOut',      LocalDataProperty : catalogItem_ID, ValueListProperty : 'ID' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'description' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'unitPrice' }
            ]
        }
    );
    vendor   @(
        Common.Text            : vendor.name,
        Common.TextArrangement : #TextOnly
    );
    category @(
        Common.Text            : category.name,
        Common.TextArrangement : #TextOnly
    );
};

annotate service.ApprovalHistory with @(
    UI.HeaderInfo : {
        TypeName       : '{i18n>Approval}',
        TypeNamePlural : '{i18n>ApprovalSection}',
        Title          : { Value : action_code }
    },

    UI.LineItem : [
        { $Type : 'UI.DataField', Value : createdAt,   ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : action_code, ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : actor,       ![@UI.Importance] : #High },
        {
            $Type                 : 'UI.DataField',
            Value                 : fromStatus,
            ![@UI.Importance]     : #Low,
            ![@HTML5.CssDefaults] : { $Type : 'HTML5.CssDefaultsType', width : '9rem' }
        },
        {
            $Type                 : 'UI.DataField',
            Value                 : toStatus,
            ![@UI.Importance]     : #Low,
            ![@HTML5.CssDefaults] : { $Type : 'HTML5.CssDefaultsType', width : '9rem' }
        },
        { $Type : 'UI.DataField', Value : comment,     ![@UI.Importance] : #Medium }
    ]
);

annotate service.ApprovalHistory with {
    action @(
        Common.Text            : action.name,
        Common.TextArrangement : #TextOnly
    );
    fromStatus @(
        Common.Text            : fromState.name,
        Common.TextArrangement : #TextOnly
    );
    toStatus @(
        Common.Text            : toState.name,
        Common.TextArrangement : #TextOnly
    );
};

annotate service.PurchaseOrders with @(
    UI.HeaderInfo : {
        TypeName       : '{i18n>PurchaseOrder}',
        TypeNamePlural : '{i18n>OrdersSection}',
        Title          : { Value : number }
    },

    UI.LineItem : [
        { $Type : 'UI.DataField', Value : number,       ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : vendor_ID,    ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : orderDate,    ![@UI.Importance] : #Medium },
        { $Type : 'UI.DataField', Value : totalAmount,  ![@UI.Importance] : #High },
        { $Type : 'UI.DataField', Value : status_code,  ![@UI.Importance] : #Medium }
    ]
);

annotate service.PurchaseOrders with {
    vendor @(
        Common.Text            : vendor.name,
        Common.TextArrangement : #TextOnly
    );
    status @(
        Common.Text            : status.name,
        Common.TextArrangement : #TextOnly
    );
};

annotate service.Requisitions with @(
    Common.SideEffects #Department : {
        SourceProperties : [department_ID],
        TargetProperties : ['currency_code', 'departmentName']
    },
    Common.SideEffects #Items : {
        SourceEntities   : [items],
        TargetProperties : ['totalAmount']
    }
);

annotate service.RequisitionItems with @(
    Common.SideEffects #CatalogItem : {
        SourceProperties : [catalogItem_ID],
        TargetProperties : [
            'description',
            'category_code',
            'unit',
            'unitPrice',
            'netAmount',
            'vendor_ID',
            'requisition/totalAmount'
        ]
    },
    Common.SideEffects #Amounts : {
        SourceProperties : [quantity, unitPrice],
        TargetProperties : ['netAmount', 'requisition/totalAmount']
    }
);

annotate service.Requisitions with actions {
    @Common.SideEffects : {
        TargetEntities : ['in', 'in/approvals', 'in/purchaseOrders']
    }
    submit;
    @Common.SideEffects : {
        TargetEntities : ['in', 'in/approvals', 'in/purchaseOrders']
    }
    approve;
    @Common.SideEffects : {
        TargetEntities : ['in', 'in/approvals', 'in/purchaseOrders']
    }
    rejectRequisition;
    @Common.SideEffects : {
        TargetEntities : ['in', 'in/approvals', 'in/purchaseOrders']
    }
    cancel;
    @Common.SideEffects : {
        TargetEntities : ['in', 'in/approvals', 'in/purchaseOrders']
    }
    createPurchaseOrders;
};
