// Runs the code of a Code node, read from the exported workflow JSON, with sample data.
// Only what the workflows use of the n8n Code node API is provided.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const WORKFLOWS = path.join(__dirname, '..', 'workflows');
const AsyncFunction = (async () => {}).constructor;

const readNodes = (workflow) =>
  JSON.parse(fs.readFileSync(path.join(WORKFLOWS, `${workflow}.json`), 'utf8')).nodes;

const codeNodes = (workflow) => readNodes(workflow).filter((node) => node.type === 'n8n-nodes-base.code');

const codeNodeNames = (workflow) => codeNodes(workflow).map((node) => node.name).sort();

const asItems = (values) => values.map((json) => ({ json }));

const accessor = (items) => ({ first: () => items[0], all: () => items });

/**
 * Returns the `json` of every item the node outputs.
 *   input:   `json` of each input item
 *   nodes:   { 'Node name': [json, ...] }, what $('Node name') gives access to
 *   file:    content of the binary file on every input item
 *   modules: { name: module }, what require() may load; anything else throws
 *   console: replaces the console of the node
 */
async function runCodeNode(workflow, name, options = {}) {
  const { input = [{}], nodes = {}, file, modules = {}, console: nodeConsole = console } = options;
  const node = codeNodes(workflow).find((candidate) => candidate.name === name);
  if (!node) throw new Error(`No Code node "${name}" in ${workflow}.json`);
  if ((node.parameters.mode ?? 'runOnceForAllItems') !== 'runOnceForAllItems') {
    throw new Error(`"${name}": mode ${node.parameters.mode} is not supported by the test runner`);
  }

  const items = asItems(input);
  const context = {
    helpers: {
      getBinaryDataBuffer: async (index, property) => {
        if (file === undefined || !items[index] || property !== 'data') {
          throw new Error(`No binary data "${property}" on item ${index}`);
        }
        return Buffer.from(file);
      },
    },
  };
  const $ = (nodeName) => {
    if (!nodes[nodeName]) throw new Error(`No sample output for node "${nodeName}"`);
    return accessor(asItems(nodes[nodeName]));
  };
  const nodeRequire = (moduleName) => {
    if (!modules[moduleName]) throw new Error(`Module "${moduleName}" is not allowed`);
    return modules[moduleName];
  };

  const code = new AsyncFunction('$input', '$json', '$', 'require', 'console', node.parameters.jsCode);
  const output = await code.call(context, accessor(items), items[0]?.json, $, nodeRequire, nodeConsole);
  return output.map((item) => item.json);
}

/** The value of a node parameter that is one single `={{ ... }}` expression, for the item `json`. */
function evaluateExpression(workflow, name, parameter, json) {
  const value = readNodes(workflow).find((node) => node.name === name)?.parameters[parameter];
  const expression = /^=\{\{([\s\S]*)\}\}$/.exec(value)?.[1];
  if (!expression) throw new Error(`"${parameter}" of "${name}" is not one single expression`);
  return new Function('$json', `return (${expression});`)(json);
}

/** An in-memory `fs`, so that no test touches /data. `files` holds the content by path. */
function fakeFs(files = {}) {
  return {
    files,
    readFileSync: (file) => {
      if (!(file in files)) throw Object.assign(new Error(`ENOENT: ${file}`), { code: 'ENOENT' });
      return files[file];
    },
    writeFileSync: (file, content) => {
      files[file] = content;
    },
  };
}

module.exports = { codeNodeNames, evaluateExpression, fakeFs, runCodeNode };
