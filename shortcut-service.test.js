const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const {
  isValidExecutablePath,
  isValidShortcutName,
  isValidTarget,
  normalizeAlias
} = require('./shortcut-service');

test('normalizes valid aliases and rejects unsafe Windows names', () => {
  assert.equal(normalizeAlias('Maps.LNK'), 'maps');
  assert.equal(normalizeAlias('my.docs_2'), 'my.docs_2');
  for (const alias of ['../outside', '..', 'CON', 'con.log', 'with/slash', '.hidden', 'trailing.']) {
    assert.equal(normalizeAlias(alias), null, `${alias} should not be accepted`);
  }
});

test('validates shortcut paths and target input bounds', () => {
  assert.equal(isValidShortcutName('maps.lnk'), true);
  assert.equal(isValidShortcutName('../outside.lnk'), false);
  assert.equal(isValidShortcutName('maps'), false);
  assert.equal(isValidTarget('https://example.com'), true);
  assert.equal(isValidTarget('   '), false);
  assert.equal(isValidTarget(`x${'a'.repeat(4096)}`), false);
  assert.equal(isValidTarget('target\nwith line break'), false);
});

test('requires a non-empty executable path without control characters', () => {
  assert.equal(isValidExecutablePath('C:\\Program Files\\app.exe'), true);
  assert.equal(isValidExecutablePath(''), false);
  assert.equal(isValidExecutablePath('C:\\app.exe\n--flag'), false);
});

test('classifies URLs and drive or UNC paths, including trailing separators', () => {
  const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8');
  const scriptStart = html.indexOf('<script>') + '<script>'.length;
  const scriptEnd = html.lastIndexOf('</script>');
  const source = html.slice(scriptStart, scriptEnd);
  const functionStart = source.indexOf('    function classifyTarget(text) {');
  const functionEnd = source.indexOf('\n    }', functionStart) + '\n    }'.length;
  assert.ok(functionStart >= 0 && functionEnd > functionStart, 'classifier should exist in the UI script');
  const classifyTarget = new Function(
    source.slice(functionStart, functionEnd) + '; return classifyTarget;'
  )();

  assert.deepEqual(classifyTarget('https://example.com/a?b=1'), {
    trimmed: 'https://example.com/a?b=1',
    isUrl: true,
    isFilePath: false
  });
  assert.equal(classifyTarget('C:\\Folder\\').isFilePath, true);
  assert.equal(classifyTarget('\\\\server\\share').isFilePath, true);
  assert.equal(classifyTarget('C:\\bad?name').isFilePath, false);
});
