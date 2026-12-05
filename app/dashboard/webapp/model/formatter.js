sap.ui.define([
    "sap/base/i18n/Localization"
], function (Localization) {
    "use strict";

    const DEFAULT_CURRENCY = "EUR";

    const locale = () => Localization.getLanguageTag().toString();

    const toNumber = (value) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    const amount = (value, currency) =>
        new Intl.NumberFormat(locale(), {
            style: "currency",
            currency: currency || DEFAULT_CURRENCY,
            maximumFractionDigits: 0
        }).format(toNumber(value));

    const compactAmount = (value) =>
        new Intl.NumberFormat(locale(), {
            notation: "compact",
            maximumFractionDigits: 1
        }).format(toNumber(value));

    const percent = (value) =>
        new Intl.NumberFormat(locale(), {
            style: "percent",
            maximumFractionDigits: 0
        }).format(toNumber(value) / 100);

    const budgetRange = (committed, annual, currency) =>
        amount(committed, currency) + " / " + amount(annual, currency);

    return { amount, compactAmount, percent, budgetRange };
});
