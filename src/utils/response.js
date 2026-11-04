'use strict';
const reply = (body, status = 200) => ({ body, status });
module.exports = { reply };
