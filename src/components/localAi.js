import { escapeHtml } from '../utils/html.js';

export function setupLocalAi(root, getContext, appendMemo) {
  const host = document.createElement('div');
  document.body.append(host);
  let controller = null, target = null, answer = '', resultModel = '', profiles = [], deleteArmed = false;
  function showProfiles(data) {
    profiles = data.profiles;
    host.querySelector('[data-ai-profiles]').innerHTML = '<option value="">새 프로필</option>' + profiles.map(p => `<option value="${escapeHtml(p.id)}" ${p.id === data.selectedId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
    const selected = profiles.find(p => p.id === data.selectedId);
    const form = host.querySelector('[data-ai-settings]');
    if (selected) { form.elements.url.value = selected.url; form.elements.profileName.value = selected.name; host.querySelector('[name="model"]').value = selected.model; }
    form.elements.key.value = ''; form.elements.clearKey.checked = false;
    deleteArmed = false; host.querySelector('[data-ai-delete]').textContent = '선택 프로필 삭제';
  }
  async function api(url, options = {}) {
    const response = await fetch(url, options);
    if (!(response.headers.get('content-type') || '').includes('application/json')) throw Error('AI API를 찾을 수 없습니다. 수정된 app.py로 서버를 재시작하세요.');
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'AI 요청에 실패했습니다.');
    return data;
  }
  root.addEventListener('click', async event => {
    if (!event.target.closest('[data-action="open-local-ai"]')) return;
    controller?.abort();
    target = getContext(); answer = ''; resultModel = '';
    host.innerHTML = `<div class="modal-backdrop ai-backdrop"><section class="task-modal ai-modal" role="dialog" aria-modal="true" aria-label="로컬 AI 도우미"><div class="panel-title"><h2>로컬 AI 도우미</h2><button type="button" class="icon-button" data-ai-close aria-label="닫기">×</button></div><p>사내 AI API / Ollama / LM Studio · OpenAI 호환</p><label>저장된 연결 프로필<select data-ai-profiles><option value="">새 프로필</option></select></label><button type="button" class="secondary" data-ai-new>새 프로필</button><button type="button" class="secondary" data-ai-delete>선택 프로필 삭제</button><form data-ai-settings><label>프로필 이름<input name="profileName" required maxlength="100" placeholder="예: 사내 AI · 모델 A"></label><label>LLM API 기본 URL<input name="url" type="url" required maxlength="2048" placeholder="https://사내AI주소/v1"></label><label>API 키<input name="key" type="password" maxlength="8000" autocomplete="off" placeholder="발급받은 키 (같은 프로필·URL에서 빈칸이면 저장된 키 유지)"></label><label class="ai-context"><input type="checkbox" name="clearKey">저장된 키 제거</label><small>서버의 data/llm_profiles.json에 키를 평문 저장합니다. 프로필은 모든 사용자가 공유합니다. 주소 변경 시 키를 다시 입력하세요.</small><button class="secondary" type="submit">프로필 저장 및 적용</button></form><button type="button" class="secondary" data-ai-connect>연결 테스트 / 모델 목록</button><p data-ai-status role="status">서버 설정: FLOWLINE_LLM_URL (기본 http://127.0.0.1:11434/v1)</p><form data-ai-form><label>모델<input name="model" list="ai-model-options" required maxlength="200" placeholder="모델 ID 직접 입력 또는 연결 테스트"><datalist id="ai-model-options"></datalist></label><label>요청<textarea name="prompt" required maxlength="8000" placeholder="예: 이 Task의 수행 절차와 검증 체크리스트 초안을 제안해줘."></textarea></label><label class="ai-context"><input name="include" type="checkbox" ${target ? '' : 'disabled'}>선택 Task 정보 전송 (선택 사항)</label><details><summary>전송할 Task 정보 확인</summary><pre>${escapeHtml(target?.context || '선택된 Task가 없습니다.')}</pre></details><button type="submit" class="primary" data-ai-generate>초안 생성</button></form><label class="ai-result">검토용 초안<textarea readonly data-ai-answer aria-label="AI 응답"></textarea></label><small>AI 결과는 사실·사내 절차를 확인한 뒤 사용하세요. 자동 저장하거나 완료 체크하지 않습니다.</small><button type="button" class="secondary" data-ai-apply disabled>검토한 초안을 선택 Task 메모에 추가</button></section></div>`;
    host.querySelector('[name="prompt"]').focus();
    const form = host.querySelector('[data-ai-settings]');
    try {
      const data = await api('/api/ai/settings');
      if (!host.contains(form)) return;
      form.elements.url.value = data.baseUrl;
      host.querySelector('[name="model"]').value = data.model;
      host.querySelector('[data-ai-status]').textContent = data.baseUrl + (data.hasKey ? ' · 키 등록됨' : ' · 키 미설정');
      const saved = await api('/api/ai/profiles');
      if (host.contains(form)) showProfiles(saved);
    } catch (error) {
      if (!host.contains(form)) return;
      host.querySelector('[data-ai-status]').textContent = error.message;
      host.querySelector('[data-ai-connect]').disabled = true; host.querySelector('[data-ai-generate]').disabled = true;
      // A profile deleted by another user must not prevent selecting a replacement.
      try { const data = await api('/api/ai/profiles'); if (host.contains(form)) showProfiles(data); } catch (_) { /* Keep the original actionable error. */ }
    }
  });
  host.addEventListener('click', async event => {
    if (event.target.closest('[data-ai-close]')) { controller?.abort(); host.innerHTML = ''; return; }
    const status = host.querySelector('[data-ai-status]');
    if (event.target.closest('[data-ai-new]')) {
      host.querySelector('[data-ai-profiles]').value = '';
      host.querySelector('[data-ai-settings]').reset();
      host.querySelector('[name="model"]').value = '';
      host.querySelector('#ai-model-options').innerHTML = '';
      host.querySelector('[data-ai-connect]').disabled = true; host.querySelector('[data-ai-generate]').disabled = true;
      status.textContent = '새 프로필 정보를 입력하고 저장하세요.'; return;
    }
    if (event.target.closest('[data-ai-delete]')) {
      const id = host.querySelector('[data-ai-profiles]').value;
      if (!id) { status.textContent = '삭제할 프로필을 선택하세요.'; return; }
      if (!deleteArmed) { deleteArmed = true; event.target.textContent = '다시 눌러 삭제 확인'; return; }
      try {
        const data = await api('/api/ai/profiles', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({id}) });
        showProfiles(data); host.querySelector('[data-ai-settings]').reset(); host.querySelector('[name="model"]').value = '';
        host.querySelector('#ai-model-options').innerHTML = '';
        host.querySelector('[data-ai-connect]').disabled = true; host.querySelector('[data-ai-generate]').disabled = true;
        status.textContent = '프로필을 삭제했습니다. 다른 프로필을 선택하거나 새로 저장하세요.';
      } catch(error) { status.textContent = error.message; }
      return;
    }
    if (event.target.closest('[data-ai-connect]')) {
      const button = event.target.closest('button'); button.disabled = true;
      status.textContent = 'LLM 서버에 연결 중…';
      controller = new AbortController(); const signal = controller.signal;
      try {
        const data = await api('/api/ai/models', { signal });
        if (!host.contains(button)) return;
        const select = host.querySelector('#ai-model-options');
        select.innerHTML = data.models.map(model => `<option value="${escapeHtml(model)}" ${model === data.model ? 'selected' : ''}>${escapeHtml(model)}</option>`).join('');
        if (!host.querySelector('[name="model"]').value) host.querySelector('[name="model"]').value = data.model || data.models[0] || '';
        status.textContent = `${data.baseUrl} · 모델 ${data.models.length}개` + (data.models.length ? '' : ' · LLM 서버에 모델을 설치/로드하세요.');
      } catch (error) { if (error.name !== 'AbortError') status.textContent = error.message; }
      finally { button.disabled = false; }
    }
    if (event.target.closest('[data-ai-apply]') && answer && target) {
      try { appendMemo(target, `[AI 초안 · ${resultModel}]\n${answer}`); event.target.disabled = true; status.textContent = 'Task 메모에 추가했습니다. 서버 저장 오류가 표시되면 다시 확인하세요.'; }
      catch (error) { status.textContent = error.message; }
    }
  });
  host.addEventListener('input', event => {
    if (!event.target.closest('[data-ai-settings]')) return;
    host.querySelector('[data-ai-connect]').disabled = true; host.querySelector('[data-ai-generate]').disabled = true;
    host.querySelector('[data-ai-status]').textContent = '변경한 연결 설정을 먼저 저장하세요.';
  });
  host.addEventListener('change', async event => {
    if (!event.target.matches('[data-ai-profiles]')) return;
    deleteArmed = false; host.querySelector('[data-ai-delete]').textContent = '선택 프로필 삭제';
    const id = event.target.value;
    if (!id) { host.querySelector('[data-ai-new]').click(); return; }
    try {
      const data = await api('/api/ai/profiles', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action:'select',id})});
      showProfiles(data); host.querySelector('#ai-model-options').innerHTML = '';
      host.querySelector('[data-ai-connect]').disabled = false; host.querySelector('[data-ai-generate]').disabled = false;
      host.querySelector('[data-ai-status]').textContent = '프로필 적용 완료 · ' + (profiles.find(p=>p.id===id)?.hasKey ? '키 등록됨' : '키 미설정');
    } catch(error) { host.querySelector('[data-ai-status]').textContent = error.message; }
  });
  host.addEventListener('submit', async event => {
    if (event.target.matches('[data-ai-settings]')) {
      event.preventDefault();
      const form = event.target, button = form.querySelector('button'), status = host.querySelector('[data-ai-status]');
      button.disabled = true;
      try {
        const fields = new FormData(form);
        const data = await api('/api/ai/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: host.querySelector('[data-ai-profiles]').value || undefined, name: fields.get('profileName'), url: fields.get('url'), key: fields.get('key'), clearKey: fields.has('clearKey'), model: host.querySelector('[name="model"]').value }) });
        showProfiles(data);
        host.querySelector('[data-ai-connect]').disabled = false; host.querySelector('[data-ai-generate]').disabled = false;
        form.elements.key.value = '';
        host.querySelector('#ai-model-options').innerHTML = '';
        status.textContent = 'JSON 저장·적용 완료. 연결 테스트 또는 모델 ID를 입력해 생성하세요.';
      } catch (error) { status.textContent = error.message; }
      finally { button.disabled = false; }
      return;
    }
    if (!event.target.matches('[data-ai-form]')) return;
    event.preventDefault();
    const form = event.target, data = new FormData(form), status = host.querySelector('[data-ai-status]');
    const button = host.querySelector('[data-ai-generate]'), apply = host.querySelector('[data-ai-apply]');
    const connect = host.querySelector('[data-ai-connect]');
    button.disabled = true; connect.disabled = true; apply.disabled = true; answer = '';
    host.querySelector('[data-ai-answer]').value = '';
    status.textContent = '생성 중… 모델 로딩·CPU 추론은 시간이 걸릴 수 있습니다 (최대 약 120초).';
    controller = new AbortController();
    const activeController = controller;
    const timeout = setTimeout(() => activeController.abort(), 130000);
    try {
      const result = await api('/api/ai/generate', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: data.get('model'), prompt: data.get('prompt'), context: data.has('include') ? target?.context || '' : '' }) });
      if (!host.contains(form)) return;
      answer = result.answer; resultModel = result.model;
      host.querySelector('[data-ai-answer]').value = answer;
      apply.disabled = !target; status.textContent = '초안 생성 완료. 검토 후 메모에 추가할 수 있습니다.';
    } catch (error) { status.textContent = error.name === 'AbortError' ? '요청이 취소되었거나 대기 시간이 초과되었습니다.' : error.message; }
    finally { clearTimeout(timeout); button.disabled = false; connect.disabled = false; }
  });
}
