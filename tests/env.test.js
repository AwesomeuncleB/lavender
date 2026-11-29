import './helpers.js';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { siteUrl } from '../lib/env.js';

const original = process.env.SITE_URL;
after(() => { process.env.SITE_URL = original; });

test('SITE_URL is accepted in the common forms people type', () => {
  for (const v of ['https://lavender-kohl.vercel.app', 'lavender-kohl.vercel.app', 'https://lavender-kohl.vercel.app/',
    ' https://lavender-kohl.vercel.app ', '"https://lavender-kohl.vercel.app"', 'https://lavender-kohl.vercel.app/login']) {
    process.env.SITE_URL = v;
    assert.equal(siteUrl(), 'https://lavender-kohl.vercel.app', v);
  }
});

test('a SITE_URL that is not an address gives a clear error for the logs', () => {
  process.env.SITE_URL = 'https://not a site';
  assert.throws(() => siteUrl(), /SITE_URL is not a valid web address/);
});
