const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const asModuleUrl = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const dataSource = fs.readFileSync(path.join(__dirname, "../src/data/developmentTemplates.js"), "utf8");
const dataUrl = asModuleUrl(dataSource);
const catalogModule = import(dataUrl);
const htmlUrl = asModuleUrl(fs.readFileSync(path.join(__dirname, "../src/utils/html.js"), "utf8"));
const viewSource = fs.readFileSync(path.join(__dirname, "../src/components/templateLibrary.js"), "utf8")
  .replace('"../utils/html.js"', JSON.stringify(htmlUrl))
  .replace('"../data/developmentTemplates.js"', JSON.stringify(dataUrl));
const viewModule = import(asModuleUrl(viewSource));

test("development catalog covers each requested stage and has immutable, independent definitions", async () => {
  const { getDevelopmentTemplates, getDevelopmentTemplate } = await catalogModule;
  const templates = getDevelopmentTemplates();
  assert.equal(templates.length, 7);
  assert.deepEqual(new Set(templates.map(item => item.category)), new Set(["requirements", "design", "coding", "review", "unit-test", "integration", "v-model"]));
  assert.equal(getDevelopmentTemplate("not-a-template"), null);
  assert.ok(Object.isFrozen(templates));
  assert.ok(Object.isFrozen(templates[0].workflow.tasks[0].executionContract));
  const copy = structuredClone(templates[0].workflow);
  copy.tasks[0].planning.estimatedHours = 999;
  copy.tasks[0].checklist[0].text = "changed";
  assert.notEqual(templates[0].workflow.tasks[0].planning.estimatedHours, 999);
  assert.notEqual(templates[0].workflow.tasks[0].checklist[0].text, "changed");
  assert.equal(copy.templateSource.templateId, templates[0].id);
  assert.ok(!("instances" in copy));
  assert.ok(!("governance" in copy));
});

test("every catalog graph has valid prerequisites, internal bindings and a usable human approval path", async () => {
  const { getDevelopmentTemplates } = await catalogModule;
  const allIds = new Set();
  for (const template of getDevelopmentTemplates()) {
    const { tasks } = template.workflow;
    assert.ok(tasks.length >= 4 && tasks.length <= 7, template.id);
    const taskIds = new Set(tasks.map(task => task.id));
    const visited = new Set();
    const visiting = new Set();
    function visit(task) {
      assert.ok(!visiting.has(task.id), "circular dependency: " + task.id);
      if (visited.has(task.id)) return;
      visiting.add(task.id);
      for (const id of task.dependencies) {
        assert.ok(taskIds.has(id), "missing dependency: " + id);
        visit(tasks.find(item => item.id === id));
      }
      visiting.delete(task.id);
      visited.add(task.id);
    }
    tasks.forEach(visit);
    for (const task of tasks) {
      for (const id of [task.id, ...task.subtasks.map(item => item.id), ...task.checklist.map(item => item.id)]) {
        assert.ok(!allIds.has(id), "duplicate catalog ID: " + id);
        allIds.add(id);
      }
      assert.ok(task.entry && task.instructions && task.exit, task.id);
      assert.ok(task.checklist.some(item => item.required), task.id);
      assert.ok(task.workProducts.inputs.length && task.workProducts.outputs.length, task.id);
      assert.ok(task.planning.wbsCode && ["simple", "moderate", "complex"].includes(task.planning.difficulty));
      assert.ok(Number.isFinite(task.planning.estimatedHours) && task.planning.estimatedHours > 0);
      assert.match(task.planning.estimateBasis, /참고치/);
      assert.ok(task.exceptions.some(item => /검증 실패/.test(item.condition)));
      const contract = task.executionContract;
      assert.equal(contract.inputSchemaRef, "urn:flowline:schema:activity-input:1");
      assert.equal(contract.outputSchemaRef, "urn:flowline:schema:activity-output:1");
      assert.equal(contract.inputBindings.length, task.dependencies.length);
      for (const binding of contract.inputBindings) {
        assert.ok(task.dependencies.includes(binding.fromTaskId));
        assert.equal(binding.fromPointer, "/activityResult");
        assert.equal(binding.inputPointer, "/context/upstream/" + binding.fromTaskId);
      }
      assert.ok(taskIds.has(contract.reworkPolicy.targetTaskId));
      assert.equal(contract.approvalPolicy.humanOnly, true);
      assert.ok(contract.approvalPolicy.distinctFromRoles.includes("author"));
      assert.equal(contract.approvalPolicy.requiredRoleId, "reviewer");
      assert.equal(contract.toolPolicy.network, "none");
      assert.deepEqual(contract.toolPolicy.allowedTools, []);
      assert.ok(contract.roles.every(role => role.autonomyTier !== "T4"));
      assert.ok(contract.roles.find(role => role.roleId === "reviewer" && role.kind === "human"));
      for (const step of contract.steps) {
        assert.ok(contract.roles.some(role => role.roleId === step.roleId));
        assert.ok(task.subtasks.some(item => item.id === step.subtaskId));
        assert.equal(step.toolId, null, "a starting template must not silently connect a runner");
      }
    }
  }
});

test("parallel preparation converges before test execution", async () => {
  const { getDevelopmentTemplate } = await catalogModule;
  for (const id of ["unit-testing", "integration-testing"]) {
    const tasks = getDevelopmentTemplate(id).workflow.tasks;
    const execution = tasks.find(task => task.id.endsWith("-execute"));
    assert.equal(execution.dependencies.length, 2);
    const parents = execution.dependencies.map(parentId => tasks.find(task => task.id === parentId));
    assert.equal(parents[0].position.x, parents[1].position.x);
    assert.notEqual(parents[0].position.y, parents[1].position.y);
    assert.ok(parents.every(parent => parent.position.x < execution.position.x));
  }
});

test("picker stays closed until requested and renders selection, effort context and role previews", async () => {
  const { renderTemplateLibrary } = await viewModule;
  assert.equal(renderTemplateLibrary(), "");
  assert.equal(renderTemplateLibrary({ templateDialogOpen: false }), "");
  const markup = renderTemplateLibrary({ templateDialogOpen: true, templateCategory: "review", selectedTemplateId: "peer-review" });
  assert.match(markup, /role="dialog"/);
  assert.match(markup, /aria-modal="true"/);
  assert.match(markup, /data-action="apply-development-template" data-template-id="peer-review"/);
  assert.match(markup, /업무 분해와 선행 관계/);
  assert.match(markup, /사람 수행 기준 참고치/);
  assert.match(markup, /작성자와 다른 검토자/);
  assert.match(markup, /AI T[12]/);
  assert.match(markup, /도구 T3/);
  assert.match(markup, /검토 기준선 manifest/);
  assert.doesNotMatch(markup, /data-action="select-development-template" data-template-id="unit-testing"/);
  const fallback = renderTemplateLibrary({ templateDialogOpen: true, selectedTemplateId: '"><script>alert(1)</script>' });
  assert.doesNotMatch(fallback, /<script>/);
  assert.match(fallback, /data-action="apply-development-template" data-template-id="requirements-development"/);
});
