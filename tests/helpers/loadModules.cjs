const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto").webcrypto;

function loadModules(names, additions = {}) {
  const root = path.resolve(__dirname, "../../src");
  const registry = Object.create(null);
  const context = vm.createContext({ console, structuredClone, crypto, Date, setTimeout, clearTimeout, ...additions, __modules: registry });
  function load(name) {
    name = name.replace(/\.js$/, "");
    if (registry[name]) return registry[name];
    let source = fs.readFileSync(path.join(root, name + ".js"), "utf8");
    source = source.replace(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?/g, (_, identifiers, specifier) => {
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(name), specifier)).replace(/\.js$/, "");
      load(dependency);
      return `const { ${identifiers} } = __modules[${JSON.stringify(dependency)}];`;
    });
    const exports = [];
    source = source.replace(/export\s+(const|function|class)\s+([\w$]+)/g, (_, kind, id) => { exports.push(id); return `${kind} ${id}`; });
    vm.runInContext(`(function () {\n${source}\n__modules[${JSON.stringify(name)}] = { ${exports.join(", ")} };\n})();`, context, { filename: name + ".js", timeout: 10000 });
    return registry[name];
  }
  if (typeof names === "string") return load(names);
  (names || []).forEach(load);
  return registry;
}
module.exports = { loadModules };
