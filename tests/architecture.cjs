'use strict';
const fs = require('node:fs'),
    path = require('node:path'),
    assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
for (const folder of ['config', 'routes', 'controllers', 'services', 'models', 'middlewares', 'utils'])
    assert.ok(fs.readdirSync(path.join(root, 'src', folder)).length, folder + ' is populated');
for (const file of fs.readdirSync(path.join(root, 'src/controllers'))) {
    const source = fs.readFileSync(path.join(root, 'src/controllers', file), 'utf8');
    assert.ok(!/SELECT|INSERT INTO|UPDATE\s+\w+\s+SET/.test(source), 'controllers contain no SQL: ' + file);
}
for (const file of fs.readdirSync(path.join(root, 'src/services'))) {
    const source = fs.readFileSync(path.join(root, 'src/services', file), 'utf8');
    assert.ok(!/\b(req|res)\./.test(source), 'services are independent of Express: ' + file);
    assert.ok(!/\b(memoryDb|nextIds|usePostgres)\b/.test(source), 'no memory fallback: ' + file);
}
const actual = [];
for (const file of fs.readdirSync(path.join(root, 'src/routes'))) {
    const source = fs.readFileSync(path.join(root, 'src/routes', file), 'utf8');
    for (const match of source.matchAll(/router\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)['"]/g))
        actual.push(match[1] + ' ' + match[2]);
}
assert.equal(new Set(actual).size, actual.length, 'no duplicate routes');
assert.deepEqual(
    actual.sort(),
    require('./fixtures/api-routes.json'),
    'all original API routes are preserved',
);
assert.ok(
    fs.readFileSync(path.join(root, 'server.js'), 'utf8').split('\n').length < 60,
    'entrypoint stays small',
);
console.log('Architecture checks passed; ' + actual.length + ' API routes preserved.');
