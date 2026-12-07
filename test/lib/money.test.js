const money = require('../../srv/lib/money');
const { lineValue, sumItems } = require('../../srv/lib/totals');

describe('Decimal amounts', () => {
    test.each([
        ['1.005', '1.01'],
        ['0.145', '0.15'],
        ['1.255', '1.26'],
        ['-2.675', '-2.68'],
        ['12345678901.235', '12345678901.24'],
        [0.1 + 0.2, '0.30'],
        ['1e-7', '0.00'],
        [null, '0.00'],
        ['', '0.00'],
        ['not a number', '0.00']
    ])('formats %p as %s', (value, expected) => {
        expect(money.format(value)).toBe(expected);
    });

    test('line values are rounded half up to two decimals instead of through floating point', () => {
        expect(lineValue({ quantity: 1.005, unitPrice: 1 })).toBe('1.01');
        expect(lineValue({ quantity: '0.145', unitPrice: '1.00' })).toBe('0.15');
        expect(lineValue({ quantity: '3', unitPrice: '0.10' })).toBe('0.30');
        expect(lineValue({ quantity: '13.500', unitPrice: '1450.00' })).toBe('19575.00');
    });

    test('the total is the sum of the rounded line values', () => {
        expect(sumItems([
            { quantity: '1.005', unitPrice: '1.00' },
            { quantity: '0.145', unitPrice: '1.00' }
        ])).toBe('1.16');

        expect(sumItems([
            { quantity: '0.333', unitPrice: '1.00' },
            { quantity: '0.333', unitPrice: '1.00' },
            { quantity: '0.333', unitPrice: '1.00' }
        ])).toBe('0.99');

        expect(sumItems(Array.from({ length: 10 }, () => ({ quantity: 1, unitPrice: 0.1 })))).toBe('1.00');
        expect(sumItems([])).toBe('0.00');
    });

    test('amounts are compared and subtracted exactly', () => {
        expect(money.compare('100.10', '100.1')).toBe(0);
        expect(money.compare('100.11', '100.10')).toBe(1);
        expect(money.compare('0.29', 0.1 + 0.2)).toBe(-1);
        expect(money.subtract('250000.00', '2460.00')).toBe('247540.00');
        expect(money.subtract('100.10', '100.10')).toBe('0.00');
        expect(money.subtract('0.00', '0.01')).toBe('-0.01');
    });

    test('database bindings are numbers with at most two decimals', () => {
        expect(money.toNumber('1450.005')).toBe(1450.01);
        expect(money.toNumber(0.1 + 0.2)).toBe(0.3);
    });
});
