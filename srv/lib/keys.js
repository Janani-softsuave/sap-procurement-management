const keyOf = (req) => {
    const last = req.params[req.params.length - 1];
    return last && typeof last === 'object' ? last.ID : last;
};

module.exports = { keyOf };
