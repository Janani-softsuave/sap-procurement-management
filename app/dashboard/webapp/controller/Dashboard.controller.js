sap.ui.define([
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/base/i18n/Localization",
    "sap/ui/core/Theming",
    "procurement/dashboard/model/formatter"
], function (Controller, JSONModel, Localization, Theming, formatter) {
    "use strict";

    const STORAGE_KEY = "procurement.dashboard.preferences";

    const readPreferences = () => {
        try {
            return JSON.parse(window.localStorage.getItem(STORAGE_KEY)) || {};
        } catch (error) {
            return {};
        }
    };

    const writePreferences = (preferences) => {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
        } catch (error) {
            return;
        }
    };

    return Controller.extend("procurement.dashboard.controller.Dashboard", {
        formatter: formatter,

        onInit: function () {
            const stored = readPreferences();
            const language = stored.language || Localization.getLanguage().slice(0, 2);
            const theme = stored.theme || Theming.getTheme();

            this.getView().setModel(new JSONModel({
                language: ["en", "de", "fr", "es"].includes(language) ? language : "en",
                theme: theme
            }), "view");

            if (stored.language) Localization.setLanguage(stored.language);
            if (stored.theme) Theming.setTheme(stored.theme);
        },

        onLanguageChange: function (event) {
            const language = event.getSource().getSelectedKey();
            Localization.setLanguage(language);
            writePreferences({ ...readPreferences(), language: language });
            this.getView().getModel().refresh();
        },

        onThemeChange: function (event) {
            const theme = event.getParameter("item").getKey();
            Theming.setTheme(theme);
            writePreferences({ ...readPreferences(), theme: theme });
        },

        onOpenRequisitions: function () {
            window.location.hash = "#Requisition-manage";
        }
    });
});
