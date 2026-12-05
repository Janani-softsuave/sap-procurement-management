sap.ui.define([], function () {
    "use strict";

    const STORAGE_KEY = "procurement.dashboard.preferences";

    const read = () => {
        try {
            return JSON.parse(window.localStorage.getItem(STORAGE_KEY)) || {};
        } catch (error) {
            return {};
        }
    };

    const write = (preferences) => {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
        } catch (error) {
            return;
        }
    };

    return { read, write };
});
