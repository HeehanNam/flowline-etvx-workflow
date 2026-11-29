// Only the catalogue's generated generic bindings follow graph edits automatically.
// Custom JSON pointers remain explicit; workflow validation reports broken references.
export function synchronizeGeneratedBindings(workflow) {
  for (const task of workflow.tasks) {
    const contract = task.executionContract;
    if (contract?.contractVersion !== "1.0.0" || contract.inputSchemaRef !== "urn:flowline:schema:activity-input:1" || !Array.isArray(contract.inputBindings)) continue;
    const encoded = id => id.replace(/~/g, "~0").replace(/\//g, "~1");
    const generated = contract.inputBindings.every(binding => binding.fromPointer === "/activityResult" && binding.inputPointer === "/context/upstream/" + encoded(binding.fromTaskId));
    if (!generated) continue;
    contract.inputBindings = task.dependencies.map(id => ({ inputPointer: "/context/upstream/" + encoded(id), fromTaskId: id, fromPointer: "/activityResult" }));
  }
  return workflow;
}

export function assertTaskCanBeRemoved(workflow, taskId) {
  for (const task of workflow.tasks) {
    if (task.id === taskId) continue;
    const contract = task.executionContract;
    if (contract?.reworkPolicy?.targetTaskId === taskId) throw new Error(`${task.title}의 재작업 대상입니다. 실행 계약에서 새 대상을 지정한 뒤 삭제해 주세요.`);
    for (const binding of contract?.inputBindings || []) {
      if (binding.fromTaskId !== taskId) continue;
      const generated = contract.inputSchemaRef === "urn:flowline:schema:activity-input:1" && binding.fromPointer === "/activityResult" && binding.inputPointer === "/context/upstream/" + taskId.replace(/~/g, "~0").replace(/\//g, "~1");
      if (!generated) throw new Error(`${task.title}이 이 Task의 산출물을 입력으로 사용합니다. 실행 계약의 입력 바인딩을 수정한 뒤 삭제해 주세요.`);
    }
  }
}
