sap.ui.define([
    "sap/base/i18n/Localization"
], function (Localization) {
    "use strict";

    const CURRENCY = "EUR";

    const locale = () => Localization.getLanguageTag().toString();

    const toNumber = (value) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    return {
        amount: function (value) {
            return new Intl.NumberFormat(locale(), {
                style: "currency",
                currency: CURRENCY,
                maximumFractionDigits: 0
            }).format(toNumber(value));
        },

        compactAmount: function (value) {
            return new Intl.NumberFormat(locale(), {
                notation: "compact",
                maximumFractionDigits: 1
            }).format(toNumber(value));
        },

        percent: function (value) {
            return new Intl.NumberFormat(locale(), {
                style: "percent",
                maximumFractionDigits: 0
            }).format(toNumber(value) / 100);
        }
    };
});
