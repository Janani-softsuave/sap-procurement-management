sap.ui.define([
    "sap/ui/core/mvc/ControllerExtension"
], function (ControllerExtension) {
    "use strict";

    const FILTERS = ["status_code", "department_ID"];

    return ControllerExtension.extend("procurement.requisitions.ext.controller.ListReportExt", {
        override: {
            routing: {
                onAfterBinding: function () {
                    if (this.applied) return;
                    this.applied = true;
                    const parameters = new URLSearchParams(window.location.search);
                    const api = this.base.getExtensionAPI();
                    FILTERS.forEach((name) => {
                        const values = parameters.getAll(name).filter(Boolean);
                        if (values.length) api.setFilterValues(name, "EQ", ...values);
                    });
                }
            }
        }
    });
});
