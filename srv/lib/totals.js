const money = require('./money');

const toNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const lineValue = (item) => money.fromCents(money.lineCents(item.quantity, item.unitPrice));

const sumItems = (items) =>
    money.fromCents(items.reduce((total, item) => total + money.lineCents(item.quantity, item.unitPrice), 0n));

module.exports = { toNumber, lineValue, sumItems };
