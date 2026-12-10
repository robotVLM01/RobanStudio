const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Minimal DOM for exercising the real action dialog handlers in Node.
class Element {
  children = [];
  handlers = {};
  attributes = {};
  append(...children) { this.children.push(...children); }
  replaceChildren() { this.children = []; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  querySelector(selector) {
    if (selector === '[aria-pressed="true"]') return this.find(node => node.attributes['aria-pressed'] === 'true');
    assert.ok(selector.startsWith('.'), 'unsupported test selector ' + selector);
    return this.find(node => node.className?.split(' ').includes(selector.slice(1)));
  }
  contains(element) { return Boolean(this.find(node => node === element)); }
  focus() { document.activeElement = this; }
  addEventListener(event, handler) { this.handlers[event] = handler; }
  showModal() { this.open = true; }
  close() { this.open = false; this.handlers.close(); }
  remove() { document.body.children = document.body.children.filter(node => node !== this); }
  find(predicate) {
    if (predicate(this)) return this;
    for (const child of this.children) {
      const match = child.find(predicate);
      if (match) return match;
    }
  }
}

global.document = {
  body: new Element(),
  createElement: () => new Element(),
  createElementNS: () => new Element(),
};
global.window = {};
window.RobanPython = require('../frontend/python-guard.js');
require('../frontend/python-robot.js');
require('../frontend/core.js');
require('../frontend/actions.js');

const core = window.RobanCore;
for (const name of ['举手', '伸展手臂', '点头', '鞠躬']) {
  test(name + ' preview, confirmation, version 1 round trip and export', () => {
    const tracks = JSON.parse(fs.readFileSync(
      path.join(__dirname, 'fixtures/course-actions', name + '.json'), 'utf8'));
    const action = {id: 'course-action', name, tracks};
    const project = {
      version: 1, name, actions: [],
      nodes: [{id: 's', type: 'start', params: {}, x: 0, y: 0}],
      edges: [],
    };

    function preview() {
      core.validateTrackStructure(tracks);
      window.RobanActions.open({action, imported: true, onSave: saved => project.actions.push(saved)});
      const dialog = document.body.children[0];
      assert.ok(dialog.open);
      return dialog;
    }
    function click(dialog, label) {
      dialog.find(node => node.textContent === label).handlers.click();
    }
    click(preview(), '取消');
    assert.deepEqual(project.actions, []);
    const dialog = preview();
    assert.equal(dialog.find(node => node.className === 'ra-error').textContent, '');
    assert.deepEqual(project.actions, []);
    click(dialog, '保存轨迹');
    assert.deepEqual(project.actions, [action]);

    project.nodes.push({id: 'a', type: 'call_action', params: {action_id: action.id}, x: 260, y: 0});
    project.edges.push({from: 's', to: 'a'});
    const restored = JSON.parse(JSON.stringify(project));
    assert.deepEqual(restored.actions, [action]);
    assert.equal(restored.nodes[1].params.action_id, action.id);
    const {code, detached} = core.compile(restored);
    assert.deepEqual(detached, []);
    assert.match(code, /    action_1\(\)  # /);
    for (const [servo, frames] of Object.entries(tracks)) {
      const match = code.match(new RegExp('\\n        ' + servo + ': \\[([\\s\\S]*?)\\n        \\],'));
      assert.ok(match, 'export includes servo ' + servo);
      assert.deepEqual(JSON.parse('[' + match[1].trim().replace(/,$/, '') + ']'), frames);
    }
  });
}
