const SCALE = 6;
const FACTOR = 10n ** BigInt(SCALE);
const CENT = FACTOR / 100n;

const toScaled = (value) => {
    if (value === null || value === undefined || value === '') return 0n;
    let text = typeof value === 'number' ? value.toFixed(SCALE) : String(value).trim();
    if (/e/i.test(text)) text = Number(text).toFixed(SCALE);

    const match = /^(-?)(\d*)(?:\.(\d*))?$/.exec(text);
    if (!match) return 0n;

    const [, sign, whole, fraction = ''] = match;
    const digits = BigInt((whole || '0') + (fraction + '0'.repeat(SCALE)).slice(0, SCALE));
    return sign ? -digits : digits;
};

const roundToCents = (scaled) => {
    const magnitude = scaled < 0n ? -scaled : scaled;
    const cents = (magnitude + CENT / 2n) / CENT;
    return scaled < 0n ? -cents : cents;
};

const toCents = (value) => roundToCents(toScaled(value));

const lineCents = (quantity, unitPrice) => roundToCents((toScaled(quantity) * toScaled(unitPrice)) / FACTOR);

const fromCents = (cents) => {
    const negative = cents < 0n;
    const magnitude = negative ? -cents : cents;
    const whole = magnitude / 100n;
    const fraction = String(magnitude % 100n).padStart(2, '0');
    return `${negative ? '-' : ''}${whole}.${fraction}`;
};

const format = (value) => fromCents(toCents(value));

const compare = (left, right) => {
    const a = toCents(left);
    const b = toCents(right);
    return a === b ? 0 : a > b ? 1 : -1;
};

const subtract = (left, right) => fromCents(toCents(left) - toCents(right));

const toNumber = (value) => Number(format(value));

module.exports = { toCents, lineCents, fromCents, format, compare, subtract, toNumber };
