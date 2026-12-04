export function renderLayout(state, content, sidebarActions = "") {
 const nav = [["dashboard", "개요", "◫"], ["workflows", "Workflow 설계", "◇"], ["runs", "실행 현황", "▶"]];
 return `<div class="shell"><aside class="sidebar">
  <div class="brand"><span class="brand-mark">F</span><div><strong>Flowline</strong><small>ETVX workflow</small></div></div>
  <nav>${nav.map(([view, label, icon]) => `<button class="nav-item ${state.activeView === view ? "active" : ""}" data-action="navigate" data-view="${view}"><span>${icon}</span>${label}</button>`).join("")}</nav>
  ${sidebarActions}
  <div class="sidebar-note"><strong>Flask + SQLite</strong><span>Workflow와 좌표를 서버에 저장합니다.</span></div>
 </aside><main class="main">${content}</main><div id="toast" class="toast"></div></div>`;
}
