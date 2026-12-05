const toNumber = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

const lineValue = (item) => toNumber(item.quantity) * toNumber(item.unitPrice);

const sumItems = (items) =>
    Math.round(items.reduce((total, item) => total + lineValue(item), 0) * 100) / 100;

module.exports = { toNumber, lineValue, sumItems };
