sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/ui/core/Theming",
    "procurement/dashboard/model/formatter",
    "procurement/dashboard/model/preferences",
    "procurement/dashboard/model/navigation"
], function (Controller, JSONModel, Theming, formatter, preferences, navigation) {
    "use strict";

    return Controller.extend("procurement.dashboard.controller.Dashboard", {
        formatter: formatter,

        onInit: function () {
            const stored = preferences.read();
            const theme = stored.theme || Theming.getTheme();

            const logoutUrl = navigation.logoutUrl(window.location.pathname);
            const view = new JSONModel({ theme: theme, user: "", roles: "", canLogout: logoutUrl !== null });
            this.getView().setModel(view, "view");
            this.loadUser(view);

            if (stored.theme) Theming.setTheme(stored.theme);
        },

        loadUser: function (view) {
            fetch(navigation.userUrl, { credentials: "same-origin", headers: { Accept: "application/json" } })
                .then((response) => (response.ok ? response.json() : null))
                .then((user) => {
                    if (user) view.setData({ ...view.getData(), user: user.id, roles: (user.roles || []).join(", ") });
                })
                .catch(() => {});
        },

        onLogout: function () {
            const target = navigation.logoutUrl(window.location.pathname);
            if (target) window.location.assign(target);
        },

        onThemeChange: function (event) {
            const theme = event.getParameter("item").getKey();
            Theming.setTheme(theme);
            preferences.write({ ...preferences.read(), theme: theme });
        },

        onOpenRequisitions: function (event) {
            this.open(this.filtersOf(event.getSource()));
        },

        open: function (filters) {
            const target = navigation.requisitionsUrl(window.location.pathname, filters);
            if (target) window.location.assign(target);
            else window.location.hash = navigation.semanticHash(filters);
        },

        filtersOf: function (control) {
            const filters = {};
            control.getCustomData().forEach((entry) => {
                filters[entry.getKey()] = entry.getValue();
            });
            const context = control.getBindingContext();
            if (context && context.getProperty("status_code")) filters.status_code = context.getProperty("status_code");
            if (context && control.data("department")) filters.department_ID = context.getProperty("ID");
            return filters;
        }
    });
});
