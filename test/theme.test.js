import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const themeCode = app.slice(app.indexOf('function applyTheme('), app.indexOf("$('#mobileMenu').setAttribute('aria-expanded','false');$('#mobileMenu').onclick"));

test('la preferencia oscura guardada usa AMOLED y permite volver al tema claro', () => {
  const classes = new Set();
  const document = { documentElement: { classList: {
    toggle: (name, enabled) => enabled ? classes.add(name) : classes.delete(name),
    contains: name => classes.has(name)
  } } };
  const elements = { 'meta[name="theme-color"]': {}, '#themeButton': {}, '#themeButtonMobile': {} };
  const saved = [];
  const { applyTheme, toggleTheme } = runInNewContext(themeCode+'\n({applyTheme,toggleTheme})', {
    document, $: selector => elements[selector], icon: () => '', updateSystemBar: async () => {},
    storage: { saveSetting: async (...setting) => saved.push(setting) }
  });

  applyTheme('dark');
  assert.ok(classes.has('dark'));
  assert.equal(elements['meta[name="theme-color"]'].content, '#000000');
  assert.match(elements['#themeButtonMobile'].innerHTML, /Cambiar a tema claro/);
  assert.deepEqual(saved, []);

  toggleTheme();
  assert.ok(!classes.has('dark'));
  assert.equal(elements['meta[name="theme-color"]'].content, '#3927d8');
  assert.match(elements['#themeButtonMobile'].innerHTML, /Cambiar a negro AMOLED/);
  assert.deepEqual(saved, [['theme', 'light']]);
});
