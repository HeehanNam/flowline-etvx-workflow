# Flowline

ETVX 기준으로 프로젝트 Workflow를 정의하고 실행 상태를 관리하는 Flask 기반 웹앱입니다. 개발 업무 템플릿과 AI Native 실증을 통해 구조화된 입출력·검증 증거·사람의 승인까지 연결할 수 있습니다.

## 실행

### 보안 정책으로 삭제된 파일 복구

`restore_missing_files.bat`를 더블클릭하거나 `python restore_missing_files.py`를 실행합니다. Git과 Python이 필요합니다. GitHub 이력을 fetch한 뒤 현재 로컬 커밋(HEAD)에 있는 파일 중 누락된 파일만 복원합니다. 기존 파일의 수정 내용, Git 인덱스, DB는 변경하지 않으며 pull/merge는 수행하지 않습니다. 네트워크 또는 인증 오류로 fetch가 실패해도 로컬 커밋에서 복구를 시도하고 오류를 안내합니다. 의도적으로 삭제한 추적 파일도 복원되므로 필요할 때만 실행하세요. 최신 버전으로 업데이트하는 기능과는 다릅니다.

Windows 작업 스케줄러에서 매일 실행하려면 프로그램에 `python.exe`의 전체 경로를, 인수에 이 프로젝트의 `restore_missing_files.py` 전체 경로를 지정하세요. 자동 실행에는 일시정지하는 bat 대신 py를 사용하세요. 보안 정책 자체를 우회하거나 파일 삭제를 방지하지는 않습니다.

```powershell
python -m pip install -r requirements.txt
python app.py
```

브라우저에서 [http://127.0.0.1:5050](http://127.0.0.1:5050)을 엽니다.

첫 접속 시 표시할 사용자 이름을 입력합니다. 해당 브라우저에서 이름을 기억하고 체크리스트·Subtask 체크에 이름과 시각을 기록합니다. 상단의 이름 변경으로 사용자를 바꿀 수 있습니다. 이름 변경은 과거 체크 기록을 바꾸지 않습니다. GitLab 연동은 선택 사항이며, 로그인한 경우 GitLab 계정을 우선 사용합니다. 기존 DB는 그대로 사용할 수 있고 과거 체크에 작성자 기록이 없으면 기록 없음으로 표시합니다.

AI Native 실증의 작성자·검토자는 AI 패널의 **모의 역할 전환**으로 바꿉니다. 이 기능은 GitLab 로그인 중에도 사용할 수 있으며 로그인 신원과 기존 체크 기록은 유지합니다.

`index.html`을 직접 열지 말고 반드시 Flask 주소로 접속해야 합니다. 인터넷이 차단된 폐쇄망에서도 외부 CDN 없이 동작합니다.

## 폐쇄망 배포

- 프로젝트 폴더 전체를 복사합니다.
- 최상위의 `index.html`과 `src/app.bundle.js`가 반드시 포함되어야 합니다.
- Python과 `requirements.txt`의 Flask 패키지가 필요합니다.
- 소스 모듈을 변경한 경우 `node scripts/build-classic-bundle.mjs`로 실행 번들을 다시 생성합니다.
- 실제 브라우저 실행은 ES 모듈 대신 `src/app.bundle.js` 단일 파일을 사용합니다.

## 저장 구조

- Flask가 정적 프런트엔드와 JSON API를 제공합니다.
- Workflow, 실행 인스턴스, Task 좌표는 `data/flowline.db` SQLite 파일에 저장됩니다.
- 기존 LocalStorage 데이터가 있으면 서버의 최초 데이터 생성 시 자동 이전됩니다.
- Flask API를 사용할 수 없는 정적 호스팅 환경에서는 LocalStorage 저장소로 자동 전환됩니다.
- AI Native 실행 원장도 같은 상태 안에 저장합니다. 현재 서버는 모의 실행만 허용하며, 전체 상태 저장은 운영 승인 집행이나 동시 편집용 CAS를 제공하지 않습니다.

## 주요 기능

- 자유 좌표 기반 격자 캔버스
- Task 드래그 앤 드롭과 좌표 서버 저장
- 선행 Task 관계에 따른 SVG 연결선
- Task 출력 포트에서 입력 포트로 드래그하여 연결 생성
- 화살표 선택 및 source·destination 변경
- 중복·순환 관계 차단 및 연결 삭제
- Task 설정 모달
- ETVX, 담당자, 우선순위, 선행 Task, Subtask, 체크리스트 편집
- Workflow 맵 확대·축소 및 화면 맞춤
- 체크리스트 기반 실행 및 진행률 관리
- 실행 중 Workflow 구조 편집과 이력 보존, 확장 계약 변경에 따른 재검토
- 실행본을 독립적인 Workflow 템플릿으로 저장
- Workflow JSON Export/Import
- 실행 현황 HTML 리포트 다운로드
- 현재 Task 또는 연결된 후속 Task Reset
- 요구사항·설계·코드·동료 검토·단위시험·통합시험·전체 V모델의 개발 템플릿
- WBS·난이도·참고 인시 편집과 Workflow 작업량 합계
- 구조화된 입력·결과, 수행 회차·증거, 사람 승인·반려 및 영향 범위별 재수행

## AI Native 실증 사용법

**개발업무 템플릿 선택 → WBS·ETVX 수정 → 실행 → 입력·역할 준비 → 모의 초안/JSON 결과 등록 → 필수 체크 → 검증 → 모의 역할 전환 → 검토자 승인 → Task 완료** 순서로 사용합니다.

기본 모드는 `demonstration`입니다. 실제 모델·외부 도구는 연결하지 않으며, 일반 activity 검증은 업무 산출물의 의미·품질을 자동 판정하지 않습니다. `enforced` 실행은 차단합니다. 이름 기반 모의 승인과 서버의 전체 상태 저장은 운영 권한을 검증하는 승인 경계가 아닙니다.

- [AI Native 빠른 시작](./docs/AI_NATIVE_QUICKSTART.md): 화면 사용법, JSON 형식, 반려·Reset·변경 영향, 도메인 API와 실증 범위.
- [개발 절차 템플릿](./docs/DEVELOPMENT_TEMPLATES.md): 7개 시작 템플릿, WBS·작업량 가정과 사람·AI·도구의 역할.
- [임베디드 C/C++ 동료 검토 실증](./examples/embedded-review/README.md): 합성 증거를 사용한 반려 → 수정 → 재검증 → 승인 사례.
- [MVP 구현 지침](./MVP_IMPLEMENTATION_GUIDE.md): 모듈 경계, 데이터 모델과 확장 구현 원칙.

## 검증

저장소 루트에서 실행합니다. JavaScript 검증에는 Node.js가 필요합니다.

```sh
node scripts/build-classic-bundle.mjs
node --test tests/*.test.cjs
python -m unittest discover -s tests -p "test_*.py"
node examples/embedded-review/run-demo.cjs
```

마지막 명령은 실제 도메인 API로 두 번의 모의 검토를 재현합니다. 검토 완료 후 단위시험 Task는 `ready`가 되며, 컴파일러·분석기·AI 모델·실제 단위시험을 실행하지는 않습니다.

선택적인 화면 이벤트 통합 검사는 `npm ci` 후 `npm run build`와 `npm run test:ui`로 실행합니다. jsdom이 필요한 개발 검사이며, 앱 실행에는 npm 설치가 필요하지 않습니다. 이 검사는 모의 API를 사용하는 DOM 통합 검사로 실제 브라우저 렌더링·레이아웃 검사를 대신하지 않습니다. Node.js 요구사항과 검사 범위는 [빠른 시작의 구현 검증](./docs/AI_NATIVE_QUICKSTART.md#8-구현-검증)에 있습니다.
