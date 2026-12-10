const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('faculty lesson-plan requests have exactly one route and always use the approval controller', () => {
  const routes = [], module = { exports: {} };
  const handler = (req, res, next) => next?.();
  const fallback = new Proxy(handler, { get: () => handler });
  const canonical = { load() {}, save() {} };
  const router = Object.fromEntries(['get', 'post', 'delete', 'put', 'patch'].map(method => [method, (url, ...handlers) => routes.push({ method, url, handlers })]));
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'academicRoutes.js'), 'utf8'), {
    module, process: { env: {} },
    require: name => name === 'express' ? { Router: () => router } : name === 'express-rate-limit' ? { rateLimit: () => handler }
      : name === '../controllers/facultyLessonPlanController' ? canonical : fallback,
  });
  for (const [method, endpoint] of [['get', 'load'], ['post', 'save']]) {
    const matching = routes.filter(route => route.method === method && route.url === '/faculty-lesson-plan');
    assert.equal(matching.length, 1, 'A duplicate route would silently bypass the HOD approval workflow.');
    assert.equal(matching[0].handlers.at(-1), canonical[endpoint]);
  }
});
