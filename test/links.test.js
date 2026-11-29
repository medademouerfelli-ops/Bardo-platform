process.env.SQLITE_FILE = ':memory:';
const test = require('node:test'), assert = require('node:assert'), db = require('../lib/db'), links = require('../lib/links');
test('links: add, validate, pin, edit, delete', async () => {
  await db.ready();
  await assert.rejects(links.add({ title: 'x', url: 'https://a.org' }), /name/); await assert.rejects(links.add({ title: 'Bad', url: 'javascript:alert(1)' }), /http/); await assert.rejects(links.add({ title: 'Bad', url: 'localhost' }), /http|address/);
  const a = await links.add({ title: 'Recruitment form', url: 'forms.gle/abc', category: 'forms' }), b = await links.add({ title: 'TM calendar', url: 'https://calendar.google.com/x', category: 'nope', pinned: true });
  const l = await links.list(); assert.equal(l[0].title, 'TM calendar'); assert.equal(l[0].category, 'other'); assert.equal(l.find(x => x.id === a.id).url, 'https://forms.gle/abc');
  await links.update(a.id, { notes: 'Share on Instagram', pinned: true }); assert.equal((await links.list()).find(x => x.id === a.id).pinned, 1);
  await links.remove(b.id); assert.equal((await links.list()).length, 1);
});
