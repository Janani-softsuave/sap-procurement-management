sap.ui.define([], function () {
    "use strict";

    const DEFAULT_CURRENCY = "INR";

    const LOCALE = "en-IN";

    const toNumber = (value) => {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : 0;
    };

    const amount = (value, currency) =>
        new Intl.NumberFormat(LOCALE, {
            style: "currency",
            currency: currency || DEFAULT_CURRENCY,
            maximumFractionDigits: 0
        }).format(toNumber(value));

    const compactAmount = (value, currency) =>
        new Intl.NumberFormat(LOCALE, {
            style: "currency",
            currency: currency || DEFAULT_CURRENCY,
            notation: "compact",
            maximumFractionDigits: 1
        }).format(toNumber(value));

    const percent = (value) =>
        new Intl.NumberFormat(LOCALE, {
            style: "percent",
            maximumFractionDigits: 0
        }).format(toNumber(value) / 100);

    const budgetRange = (committed, annual, currency) =>
        amount(committed, currency) + " / " + amount(annual, currency);

    return { amount, compactAmount, percent, budgetRange };
});
