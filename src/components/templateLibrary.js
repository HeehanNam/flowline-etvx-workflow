import { escapeHtml } from "../utils/html.js";
import { DEVELOPMENT_TEMPLATE_CATEGORIES, getDevelopmentTemplates, getDevelopmentTemplate } from "../data/developmentTemplates.js";

const difficultyLabels = { simple: "단순", moderate: "보통", complex: "복잡" };

export function renderTemplateLibrary(ui = {}) {
  if (!ui.templateDialogOpen) return "";
  const templates = getDevelopmentTemplates();
  const category = DEVELOPMENT_TEMPLATE_CATEGORIES.some(item => item.id === ui.templateCategory) ? ui.templateCategory : "all";
  const visible = templates.filter(template => category === "all" || template.category === category);
  const requested = getDevelopmentTemplate(ui.selectedTemplateId);
  const selected = requested && visible.includes(requested) ? requested : visible[0];
  return `<div class="modal-backdrop template-library-backdrop"><section class="template-library-modal" role="dialog" aria-modal="true" aria-labelledby="template-library-title" data-action="modal-panel">
    <header class="template-library-header"><div><span class="eyebrow">DEVELOPMENT TEMPLATES</span><h2 id="template-library-title">개발 절차 템플릿</h2><p>필요한 절차를 선택하고, 프로젝트의 역할·입출력·완료 기준에 맞게 다듬으세요.</p></div><button type="button" class="icon-button" data-action="close-template-library" aria-label="템플릿 선택 닫기">×</button></header>
    <nav class="template-library-filters" aria-label="개발 단계">${DEVELOPMENT_TEMPLATE_CATEGORIES.map(item => `<button type="button" class="template-filter ${category === item.id ? "active" : ""}" data-action="filter-development-templates" data-template-category="${escapeHtml(item.id)}" aria-pressed="${category === item.id}">${escapeHtml(item.label)}</button>`).join("")}</nav>
    <div class="template-library-content"><div class="template-library-cards" aria-label="템플릿 목록">${visible.map(template => renderCard(template, selected)).join("")}</div>
    <article class="template-library-preview" aria-label="선택한 템플릿 미리보기">${selected ? renderPreview(selected) : "<p>선택할 템플릿이 없습니다.</p>"}</article></div>
    <footer class="template-library-footer"><p>선택한 절차를 새 Workflow로 만듭니다. 생성 후 업무와 예상 시간을 수정할 수 있습니다.</p><div><button type="button" class="secondary" data-action="close-template-library">닫기</button>${selected ? `<button type="button" class="primary" data-action="apply-development-template" data-template-id="${escapeHtml(selected.id)}">이 템플릿으로 시작 →</button>` : ""}</div></footer>
  </section></div>`;
}

function renderCard(template, selected) {
  const active = selected && selected.id === template.id;
  const total = template.workflow.tasks.reduce((sum, task) => sum + task.planning.estimatedHours, 0);
  return `<button type="button" class="template-library-card ${active ? "selected" : ""}" data-action="select-development-template" data-template-id="${escapeHtml(template.id)}" aria-pressed="${Boolean(active)}"><span class="template-card-category">${escapeHtml(categoryLabel(template.category))} · ${template.workflow.tasks.length}개 업무</span><strong>${escapeHtml(template.name)}</strong><span>${escapeHtml(template.focus)}</span><small>참고 작업량 ${total}인시 · 사람 검토·승인</small></button>`;
}

function renderPreview(template) {
  const workflow = template.workflow;
  const total = workflow.tasks.reduce((sum, task) => sum + task.planning.estimatedHours, 0);
  return `<div class="template-preview-heading"><span class="eyebrow">${escapeHtml(categoryLabel(template.category))} · V${template.version}</span><h3>${escapeHtml(template.name)}</h3><p>${escapeHtml(template.description)}</p></div>
    <div class="template-preview-facts"><span><strong>${workflow.tasks.length}</strong>개 업무</span><span><strong>${total}</strong>인시 참고치</span><span>작성자와 다른 사람 승인</span></div>
    <p class="template-estimate-note">작은 변경 단위 1건의 사람 수행 기준 참고치입니다. 규모·위험·경험에 맞게 수정하세요. 대기 시간이나 AI 절감률을 반영한 일정이 아닙니다.</p>
    <div class="template-table-scroll"><table class="template-wbs-table"><caption>업무 분해와 선행 관계</caption><thead><tr><th scope="col">WBS / 업무</th><th scope="col">선행</th><th scope="col">난이도</th><th scope="col">참고 인시</th></tr></thead><tbody>${workflow.tasks.map(task => `<tr><th scope="row"><small>${escapeHtml(task.planning.wbsCode)}</small>${escapeHtml(task.title)}</th><td>${task.dependencies.length ? task.dependencies.map(id => { const parent = workflow.tasks.find(item => item.id === id); return escapeHtml(parent ? parent.planning.wbsCode : id); }).join(", ") : "시작"}</td><td><span class="difficulty-badge ${escapeHtml(task.planning.difficulty)}">${difficultyLabels[task.planning.difficulty]}</span></td><td>${task.planning.estimatedHours}</td></tr>`).join("")}</tbody></table></div>
    <h4>업무별 입출력과 역할</h4><div class="template-task-previews">${workflow.tasks.map(task => `<details class="template-task-detail"><summary><span>${escapeHtml(task.planning.wbsCode)}</span> ${escapeHtml(task.title)}</summary><div class="template-task-detail-body"><dl><dt>입력</dt><dd>${task.workProducts.inputs.map(item => escapeHtml(item.name)).join(" · ")}</dd><dt>산출물·증거</dt><dd>${task.workProducts.outputs.map(item => escapeHtml(item.name)).join(" · ")}</dd><dt>완료 기준</dt><dd>${escapeHtml(task.exit)}</dd></dl><table class="template-role-table"><caption>${escapeHtml(task.title)}의 역할</caption><tbody><tr><th scope="row">사람</th><td>${escapeHtml(task.collaboration.human)}</td></tr><tr><th scope="row">AI ${escapeHtml(task.executionContract.roles.find(role => role.roleId === "aiReviewer").autonomyTier)}</th><td>${escapeHtml(task.collaboration.ai)}</td></tr><tr><th scope="row">도구 T3</th><td>${escapeHtml(task.collaboration.automation)}</td></tr><tr><th scope="row">승인</th><td>작성자와 다른 검토자가 현재 산출물과 근거를 확인합니다.</td></tr></tbody></table><p class="template-exception-note">입력 부족·검증 실패·반려는 근거를 남기고 보완·재수행합니다. 필수 검증과 승인을 생략하지 않습니다.</p></div></details>`).join("")}</div>
    <p class="template-readiness-note">AI·도구를 연결하기 전에도 사람이 입력과 결과를 기록하며 절차를 확인할 수 있습니다. AI의 분석·초안과 도구 실행 권한은 업무별로 조정합니다.</p>`;
}

function categoryLabel(id) {
  const category = DEVELOPMENT_TEMPLATE_CATEGORIES.find(item => item.id === id);
  return category ? category.label : id;
}
