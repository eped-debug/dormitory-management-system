'use strict';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
module.exports = { fail };
