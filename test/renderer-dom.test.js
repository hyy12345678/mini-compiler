const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');

const rendererPath = path.resolve(__dirname, '../../MiniFramework/framework/src/main/assets/renderer.html');
const rendererHtml = fs.readFileSync(rendererPath, 'utf8');

function createRendererDom() {
  const htmlQueue = [];
  const patchesQueue = [];
  const cssQueue = [];
  const events = [];
  const dom = new JSDOM(rendererHtml, {
    runScripts: 'dangerously',
    pretendToBeVisual: true
  });
  const { window } = dom;

  window.__rendererBridge__ = {
    pullHTML: () => htmlQueue.shift() || null,
    pullPatches: () => patchesQueue.shift() || null,
    pullCSS: () => cssQueue.shift() || null,
    postEvent: (eventJson) => events.push(JSON.parse(eventJson))
  };

  return {
    window,
    document: window.document,
    events,
    renderHTML(html) {
      htmlQueue.push(html);
      window.__pullAndRenderHTML__();
    },
    applyPatches(patches) {
      patchesQueue.push(JSON.stringify(patches));
      window.__pullAndApplyPatches__();
    },
    applyCSS(css) {
      cssQueue.push(css);
      window.__pullAndApplyCSS__();
    },
    close() {
      window.close();
    }
  };
}

function vnode(type, props, children = []) {
  return { type, props: props || {}, children, text: null, key: null };
}

function text(value) {
  return { type: '__TEXT__', props: {}, children: [], text: String(value), key: null };
}

function dispatch(window, target, type) {
  target.dispatchEvent(new window.Event(type, { bubbles: true, cancelable: true }));
}

test('renderer DOM renders HTML, injects CSS, and applies every patch type', (t) => {
  const renderer = createRendererDom();
  t.after(() => renderer.close());

  renderer.renderHTML('<view id="root" class="before"><text id="label">before</text><text id="remove">remove</text></view>');
  renderer.applyCSS('.after { color: rgb(1, 2, 3); }');

  const { document } = renderer;
  assert.equal(document.querySelector('#root').className, 'before');
  assert.equal(document.querySelector('#label').textContent, 'before');
  assert.equal(document.querySelector('#__mini_app_css__').textContent, '.after { color: rgb(1, 2, 3); }');

  renderer.applyPatches([
    { t: 2, p: [], props: { class: 'after', title: 'updated' } },
    { t: 3, p: [0], text: 'after' },
    { t: 4, p: [], index: 1, vnode: vnode('text', { id: 'inserted' }, [text('inserted')]) },
    { t: 5, p: [], index: 2 },
    { t: 1, p: [1], vnode: vnode('view', { id: 'replacement' }, [text('replacement')]) }
  ]);

  assert.equal(document.querySelector('#root').className, 'after');
  assert.equal(document.querySelector('#root').getAttribute('title'), 'updated');
  assert.equal(document.querySelector('#label').textContent, 'after');
  assert.equal(document.querySelector('#remove'), null);
  assert.equal(document.querySelector('#inserted'), null);
  assert.equal(document.querySelector('#replacement').textContent, 'replacement');
});

test('renderer delegates bindtap with dataset and stops bubbling at catchtap', (t) => {
  const renderer = createRendererDom();
  t.after(() => renderer.close());

  renderer.renderHTML(
    '<view id="parent" data-bindtap="onParent" data-v-parent="yes">' +
      '<button id="child" data-bindtap="onChild" data-v-id="42">tap</button>' +
    '</view>'
  );
  dispatch(renderer.window, renderer.document.querySelector('#child'), 'click');

  assert.deepEqual(renderer.events.map((event) => event.handlerName), ['onChild', 'onParent']);
  assert.deepEqual(renderer.events[0].dataset, { id: '42' });
  assert.deepEqual(renderer.events[1].dataset, { parent: 'yes' });
  assert.equal(renderer.events[0].type, 'tap');
  assert.equal(renderer.events[0].target.id, 'child');
  assert.deepEqual(renderer.events[0].target.dataset, { id: '42' });
  assert.equal(renderer.events[1].target.id, 'child');
  assert.deepEqual(renderer.events[1].target.dataset, { id: '42' });
  assert.equal(renderer.events[1].currentTarget.id, 'parent');
  assert.deepEqual(renderer.events[1].currentTarget.dataset, { parent: 'yes' });

  renderer.events.length = 0;
  renderer.renderHTML(
    '<view id="parent" data-bindtap="onParent">' +
      '<button id="child" data-catchtap="onChildCatch">tap</button>' +
    '</view>'
  );
  dispatch(renderer.window, renderer.document.querySelector('#child'), 'click');

  assert.deepEqual(renderer.events.map((event) => event.handlerName), ['onChildCatch']);
});

test('renderer dispatches longtap, honors catchlongtap, and suppresses the following click', async (t) => {
  const renderer = createRendererDom();
  t.after(() => renderer.close());

  renderer.renderHTML(
    '<view id="parent" data-bindlongtap="onParentLong">' +
      '<button id="child" data-catchlongtap="onChildLong" data-bindtap="onChildTap">hold</button>' +
    '</view>'
  );

  const child = renderer.document.querySelector('#child');
  dispatch(renderer.window, child, 'pointerdown');
  await new Promise((resolve) => renderer.window.setTimeout(resolve, 550));
  dispatch(renderer.window, child, 'click');

  assert.deepEqual(renderer.events.map((event) => event.handlerName), ['onChildLong']);
  assert.equal(renderer.events[0].type, 'longtap');
});
