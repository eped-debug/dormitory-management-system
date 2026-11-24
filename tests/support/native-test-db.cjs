'use strict';
// Isolated native PostgreSQL fallback for machines without enough WASM address space.
const { Client } = require('pg');
const crypto = require('node:crypto');
require('dotenv').config({ quiet: true });
class PGlite {
    constructor() {
        this.name = 'dorm_test_' + crypto.randomBytes(8).toString('hex');
        this.ready = this.open();
    }
    async open() {
        const base = new URL(process.env.DATABASE_URL);
        const adminUrl = new URL(base);
        adminUrl.pathname = '/postgres';
        this.admin = new Client({ connectionString: adminUrl.href });
        await this.admin.connect();
        await this.admin.query('CREATE DATABASE "' + this.name + '"');
        base.pathname = '/' + this.name;
        this.client = new Client({ connectionString: base.href });
        await this.client.connect();
    }
    async query(sql, params) {
        await this.ready;
        const r = await this.client.query(sql, params);
        if (Array.isArray(r)) return { ...r.at(-1), affectedRows: r.at(-1).rowCount || 0 };
        return { ...r, affectedRows: r.rowCount || 0 };
    }
    async exec(sql) {
        await this.ready;
        const r = await this.client.query(sql);
        return (Array.isArray(r) ? r : [r]).map((x) => ({ ...x, affectedRows: x.rowCount || 0 }));
    }
    async close() {
        if (this.closed) return;
        this.closed = true;
        await this.ready;
        await this.client.end();
        await this.admin.query('DROP DATABASE "' + this.name + '" WITH (FORCE)');
        await this.admin.end();
    }
}
module.exports = { PGlite };
