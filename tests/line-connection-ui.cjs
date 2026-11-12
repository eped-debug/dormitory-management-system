'use strict';
const assert = require('node:assert/strict'),
    fs = require('node:fs'),
    path = require('node:path'),
    vm = require('node:vm');
const { JSDOM } = require('jsdom');
const root = path.resolve(__dirname, '..');
let checks = 0;
const ok = (condition, message) => {
    assert.ok(condition, message);
    checks++;
};
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function main() {
    const dom = new JSDOM(fs.readFileSync(path.join(root, 'public/index.html'), 'utf8'), {
            url: 'https://dorm-test.example/',
            runScripts: 'outside-only',
        }),
        w = dom.window,
        d = w.document;
    w.addEventListener = () => {};
    w.matchMedia = () => ({ matches: false });
    w.alert = () => {};
    w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event('close'));
    };
    for (const file of [
        'calendar.js',
        'invoice.js',
        'app.js',
        'v32-ui.js',
        'owner-features.js',
        'line-connection.js',
        'owner-workflows.js',
    ])
        new vm.Script(fs.readFileSync(path.join(root, 'public/js', file), 'utf8'), {
            filename: file,
        }).runInContext(dom.getInternalVMContext());
    const app = vm.runInContext('App', dom.getInternalVMContext());
    app.token = 'owner-token';
    app.currentDorm = { dorm_id: 7, name: 'Dorm 7', access_role: 'owner' };
    const calls = [];
    let saved = false,
        ready = false;
    w.fetch = async (url, options = {}) => {
        calls.push({ url, options });
        const body = options.body ? JSON.parse(options.body) : {};
        let data;
        if (url.endsWith('/preview'))
            data = { bot: { name: 'OA 7', basic_id: '@oa7' }, verification_token: 'receipt' };
        else if (options.method === 'PUT') {
            saved = true;
            data = { message: 'Saved' };
        } else if (url.endsWith('/challenge'))
            data = {
                code: 'a'.repeat(32),
                message: 'CONNECT ' + 'a'.repeat(32),
                expires_in: 600,
                url: 'https://liff.line.me/777-test?dorm_id=7&connection_test=' + 'a'.repeat(32),
                basic_id: '@oa7',
            };
        else
            data = {
                configured: saved,
                ready,
                endpoint: 'https://dorm-test.example/liff-app.html?dorm_id=7',
                webhook: 'https://dorm-test.example/api/line/webhook/7',
                connection: saved ? { bot: { name: 'OA 7', basic_id: '@oa7' } } : null,
                webhook_status: { active: ready, success: ready },
                paired: ready,
            };
        return { ok: true, json: async () => data };
    };
    await app.loadLineConnectionStatus();
    ok(
        d.getElementById('line-connection-panel').textContent.includes('ยังไม่ได้เชื่อมต่อ'),
        'unconfigured state is clear',
    );
    ok(d.getElementById('set-line-channel-token').closest('.form-group').hidden, 'old token form hidden');
    await app.openLineConnection();

    const guide = d.getElementById('line-setup-dialog');
    ok(guide.querySelectorAll('.guide-step').length === 7, 'guide starts from OA setup in seven steps');
    ok(
        [...guide.querySelectorAll('.guide-step')].filter((s) => !s.hidden).length === 1,
        'only one guide step is visible',
    );
    guide.lineGuide.go(2);
    ok(
        guide.querySelector('.guide-count').textContent.includes('3 จาก 7'),
        'step navigation updates progress',
    );
    guide.lineGuide.go(0);

    const form = d.getElementById('line-setup-form');
    ok(
        form && form.querySelectorAll('input[type=password]').length === 2,
        'wizard asks secrets without exposing them as text',
    );
    ok(
        d.getElementById('line-setup-dialog').textContent.includes('Use webhook'),
        'manual LINE-only step explained',
    );
    for (const [key, value] of Object.entries({
        provider_id: '123',
        channel_id: '777',
        channel_secret: 's'.repeat(32),
        login_channel_id: '778',
        login_channel_secret: 't'.repeat(32),
        liff_id: '777-test',
    }))
        form.elements.namedItem(key).value = value;
    form.elements.namedItem('provider_confirmed').checked = true;
    form.dispatchEvent(new w.Event('submit', { cancelable: true }));
    await flush();
    ok(
        d.getElementById('line-setup-save') &&
            d.getElementById('line-setup-dialog').textContent.includes('OA 7'),
        'verified OA identity displayed before save',
    );
    d.getElementById('line-setup-save').click();
    await flush();
    ok(!saved, 'save requires owner confirmation of bot');
    const confirm = d.getElementById('line-setup-save').parentElement.querySelector('input[type=checkbox]');
    confirm.checked = true;
    d.getElementById('line-setup-save').click();
    await flush();
    ok(
        saved &&
            calls.some(
                (c) =>
                    c.options.method === 'PUT' && JSON.parse(c.options.body).verification_token === 'receipt',
            ),
        'save uses server-issued verification receipt',
    );
    ok(
        [...form.querySelectorAll('input[type=password]')].every((input) => !input.value),
        'secrets cleared after saving',
    );
    const challengeButton = [...d.querySelectorAll('button')].find((button) =>
        button.textContent.includes('สร้างรหัสทดสอบ'),
    );
    challengeButton.click();
    await flush();
    const link = [...d.querySelectorAll('a')].find((a) => a.textContent.includes('เปิด LIFF ทดสอบ'));
    ok(
        link?.href.includes('dorm_id=7') && link.href.includes('connection_test='),
        'phone test link bound to selected dorm',
    );
    ok(!w.localStorage.length, 'no credentials in browser local storage');
    ok(
        calls.every((c) => c.url.startsWith('/api/dormitories/7/line-connection')),
        'all wizard requests stay scoped to selected dorm',
    );
    d.getElementById('line-setup-dialog').close();
    ok(!d.getElementById('line-setup-dialog'), 'closing wizard removes credential form');
    app.currentDorm = { dorm_id: 8, access_role: 'staff' };
    await app.loadLineConnectionStatus();
    ok(d.getElementById('line-connection-panel').hidden, 'staff setup entry hidden');
    // The real LIFF init must preserve the proof through LINE's redirect and bypass tenant registration only for the setup page.
    const html = fs.readFileSync(path.join(root, 'public/liff-app.html'), 'utf8');
    const code = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n');
    new vm.Script(code);
    ok(
        code.includes('connection_test') && code.includes("sessionStorage.setItem('line_setup_test_"),
        'phone proof survives login redirect',
    );
    dom.window.close();
    console.log('LINE onboarding DOM: ' + checks + ' checks passed.');
}
main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
